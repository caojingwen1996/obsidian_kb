import hashlib
import json
import re
from uuid import UUID, uuid5

from app.core.config import Settings
from app.modules.corpus_text import CorpusError


_NAMESPACE = UUID("2b3b08d6-0e41-4a6e-9f5d-58fa55df771e")


def _serialize(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _id(*parts) -> str:
    return str(uuid5(_NAMESPACE, _serialize(parts)))


def semantic_config(settings: Settings) -> dict:
    model = settings.embedding
    space = dict(provider=model.provider, base_url=str(model.base_url).rstrip("/"),
                 model=model.model, model_revision=model.model_revision,
                 dimension=model.dimension, normalize=model.normalize, encoding_format=model.encoding_format)
    chunking = settings.chunking.model_dump()
    config = dict(embedding=space, chunking=chunking, embedding_model=model.model,
                  dimension=model.dimension, distance=settings.distance,
                  embedding_fingerprint=_digest(_serialize(space)),
                  chunker_fingerprint=_digest(_serialize(chunking)),
                  document_input_template=model.document_input_template,
                  query_input_template=model.query_input_template)
    return {**config, "config_fingerprint": _digest(_serialize(config))}


def _spans(body: str, chunking: dict):
    if not body.strip():
        raise CorpusError("CHUNKING_ERROR")
    target, maximum = chunking["target_chars"], chunking["max_chars"]
    start = 0
    while start < len(body):
        end = len(body)
        if end > start + maximum:
            low = start + chunking["min_boundary_chars"]
            preferred = start + target
            window = body[start:start + maximum]
            end = preferred
            for pattern in (r"\n[ \t]*\n", r"\n", r"[。！？；.!?;]"):
                candidates = [start + m.end() for m in re.finditer(pattern, window)
                              if start + m.end() >= low]
                if candidates:
                    end = min(candidates, key=lambda pos: (abs(pos - preferred), pos))
                    break
        if body[start:end].strip():
            yield start, end
        if end == len(body):
            break
        start = end - chunking["overlap_chars"]


def make_chunks_from_config(document: dict, index_version: str, config: dict) -> list[dict]:
    body, title = document["body"], document["title"]
    doc_id, version = document["document_id"], document["version"]
    chunks = []
    for i, (start, end) in enumerate(_spans(body, config["chunking"])):
        piece = body[start:end]
        digest = _digest(piece)
        chunk_id = _id("chunk", doc_id, version, config["chunker_fingerprint"], start, end, digest)
        text = f"标题：{title}\n\n{piece}" if title else piece
        chunks.append(dict(chunk_id=chunk_id, point_id=_id("point", index_version, chunk_id),
                           document_id=doc_id, document_version=version, persona_id=document["persona_id"],
                           version_hash=document["version_hash"], index_version=index_version, chunk_no=i,
                           start_offset=start, end_offset=end, content_hash=digest,
                           input_hash=_digest(text), input_text=text,
                           chunker_version=config["chunking"]["version"], heading=None,
                           chunker_fingerprint=config["chunker_fingerprint"],
                           embedding_fingerprint=config["embedding_fingerprint"],
                           doc_type=document["doc_type"], source=document.get("source"),
                           published_date=document.get("published_date")))
    return chunks


def make_chunks(document: dict, index_version: str, settings: Settings) -> list[dict]:
    return make_chunks_from_config(document, index_version, semantic_config(settings))
