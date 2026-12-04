"""Qdrant Local operations used by index construction and verification."""

import math

from qdrant_client import models

from app.modules.corpus_text import CorpusError
from app.providers.vectors import VectorStore


def payload(chunk, fingerprint):
    fields = ("persona_id", "document_id", "document_version", "index_version",
              "chunk_id", "chunk_no", "start_offset", "end_offset", "doc_type",
              "source", "published_date", "content_hash", "input_hash")
    return {**{name: chunk[name] for name in fields}, "embedding_fingerprint": fingerprint}


def matches(point, expected_payload, dimension):
    if point is None or point.payload != expected_payload:
        return False
    vector = point.vector
    return (isinstance(vector, list) and len(vector) == dimension
            and all(isinstance(v, (int, float)) and math.isfinite(v) for v in vector)
            and math.hypot(*vector) > 0)


class IndexVectors:
    def __init__(self, store: VectorStore):
        self.store = store

    def _call(self, operation):
        try:
            return self.store.call(operation)
        except CorpusError:
            raise
        except Exception:
            raise CorpusError("VECTOR_STORE_ERROR", retryable=True) from None

    def ensure(self, generation, *, create=False):
        name = generation["collection_name"]
        dimension = generation["dimension"]

        def check(client):
            if not client.collection_exists(name):
                if not create:
                    raise CorpusError("VECTOR_STORE_ERROR", retryable=True)
                client.create_collection(name, vectors_config=models.VectorParams(
                    size=dimension, distance=models.Distance.COSINE))
            params = client.get_collection(name).config.params.vectors
            if not isinstance(params, models.VectorParams) or (
                params.size != dimension or params.distance != models.Distance.COSINE
            ):
                raise CorpusError("INDEX_CONFIG_MISMATCH")
        self._call(check)

    def retrieve(self, collection, ids, *, optional_collection=False):
        if not ids:
            return {}
        def read(client):
            if optional_collection and not client.collection_exists(collection):
                return None
            return client.retrieve(collection, ids, with_vectors=True, with_payload=True)
        points = self._call(read)
        return None if points is None else {str(p.id): p for p in points}

    def write(self, collection, points):
        self._call(lambda client: client.upsert(collection, points, wait=True))

    def remove(self, collection, ids):
        self._call(lambda client: client.delete(
            collection, models.PointIdsList(points=ids), wait=True))
