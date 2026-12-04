CREATE TABLE IF NOT EXISTS index_versions (
    index_version TEXT PRIMARY KEY,
    task_id TEXT NOT NULL UNIQUE,
    base_version TEXT,
    persona_id TEXT NOT NULL,
    collection_name TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('building','active','retired','failed')),
    config_json TEXT NOT NULL,
    config_fingerprint TEXT NOT NULL,
    embedding_fingerprint TEXT NOT NULL,
    chunker_fingerprint TEXT NOT NULL,
    embedding_model TEXT NOT NULL,
    dimension INTEGER NOT NULL CHECK (dimension > 0),
    distance TEXT NOT NULL CHECK (distance = 'cosine'),
    created_at TEXT NOT NULL,
    published_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_index_active
ON index_versions(persona_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS document_index_builds (
    index_version TEXT NOT NULL REFERENCES index_versions(index_version),
    document_id TEXT NOT NULL,
    document_version INTEGER NOT NULL CHECK (document_version > 0),
    version_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN
        ('pending','running','ready','failed','interrupted','superseded')),
    is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0,1)),
    expected_chunks INTEGER NOT NULL DEFAULT 0 CHECK (expected_chunks >= 0),
    last_task_id TEXT,
    error_code TEXT,
    updated_at TEXT NOT NULL,
    published_at TEXT,
    PRIMARY KEY (index_version, document_id, document_version),
    FOREIGN KEY (document_id, document_version)
        REFERENCES document_versions(document_id, version),
    CHECK (is_published = 0 OR (status = 'ready' AND expected_chunks > 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_published_document
ON document_index_builds(index_version, document_id) WHERE is_published = 1;

CREATE TABLE IF NOT EXISTS chunks (
    index_version TEXT NOT NULL,
    chunk_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    document_version INTEGER NOT NULL,
    chunk_no INTEGER NOT NULL CHECK (chunk_no >= 0),
    start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
    end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
    heading TEXT,
    content_hash TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    point_id TEXT NOT NULL,
    point_status TEXT NOT NULL CHECK (point_status IN ('pending','stored','missing','removed')),
    PRIMARY KEY (index_version, chunk_id),
    UNIQUE (index_version, point_id),
    UNIQUE (index_version, document_id, document_version, chunk_no),
    FOREIGN KEY (index_version, document_id, document_version)
        REFERENCES document_index_builds(index_version, document_id, document_version)
);
CREATE INDEX IF NOT EXISTS ix_chunk_input_hash ON chunks(input_hash);
CREATE INDEX IF NOT EXISTS ix_build_status ON document_index_builds(index_version, status);

CREATE TABLE IF NOT EXISTS document_membership_revisions (
    document_id TEXT PRIMARY KEY REFERENCES documents(document_id),
    revision INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS clear_reactivated_document_publication
AFTER UPDATE OF is_active ON documents WHEN OLD.is_active=0 AND NEW.is_active=1
BEGIN
    INSERT INTO document_membership_revisions(document_id,revision) VALUES(NEW.document_id,1)
    ON CONFLICT(document_id) DO UPDATE SET revision=revision+1;
    UPDATE document_index_builds SET is_published=0
    WHERE document_id=NEW.document_id AND is_published=1;
END;
