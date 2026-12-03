CREATE TABLE IF NOT EXISTS documents (
    document_id TEXT PRIMARY KEY NOT NULL,
    persona_id TEXT NOT NULL,
    source TEXT,
    doc_type TEXT NOT NULL CHECK (doc_type IN ('article','post','comment','reply','conversation','other')),
    source_id TEXT CHECK (source_id IS NULL OR source IS NOT NULL),
    source_url_key TEXT,
    latest_version INTEGER NOT NULL CHECK (latest_version > 0),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS corpus_source_id ON documents(persona_id,source,doc_type,source_id)
    WHERE source_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS corpus_source_url ON documents(persona_id,coalesce(source,''),doc_type,source_url_key)
    WHERE source_url_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS corpus_active ON documents(persona_id,is_active,created_at);
CREATE TABLE IF NOT EXISTS document_versions (
    document_id TEXT NOT NULL REFERENCES documents(document_id),
    version INTEGER NOT NULL CHECK (version > 0),
    author TEXT NOT NULL,
    title TEXT NOT NULL,
    title_origin TEXT NOT NULL,
    source_snapshot TEXT,
    source_id_snapshot TEXT,
    source_url TEXT,
    published_at TEXT,
    published_date TEXT,
    collected_at TEXT NOT NULL,
    collected_at_origin TEXT NOT NULL,
    parent_document_id TEXT REFERENCES documents(document_id),
    raw_file_path TEXT NOT NULL UNIQUE,
    file_path TEXT NOT NULL UNIQUE,
    raw_hash TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    version_hash TEXT NOT NULL,
    body_length INTEGER NOT NULL,
    normalizer_version TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (document_id,version)
);
CREATE INDEX IF NOT EXISTS corpus_content_hash ON document_versions(content_hash);
CREATE INDEX IF NOT EXISTS corpus_published_date ON document_versions(published_date);
