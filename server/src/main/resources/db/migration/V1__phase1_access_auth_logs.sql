-- SchoolDesk v2.0 Phase 1: Access, Authentication, Invitations, Devices, Sync & Audit Logs
-- No user accounts are seeded here. Only Super Admin is bootstrapped from environment variables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(32)  NOT NULL UNIQUE,
    description VARCHAR(160) NOT NULL
);

CREATE TABLE permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module      VARCHAR(48) NOT NULL,
    action      VARCHAR(24) NOT NULL,
    UNIQUE (module, action)
);

CREATE TABLE role_permissions (
    role_id       UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE access_groups (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(40)  NOT NULL UNIQUE,
    label       VARCHAR(80)  NOT NULL,
    description VARCHAR(200) NOT NULL
);

CREATE TABLE users (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email                VARCHAR(160) NOT NULL,
    login_type           VARCHAR(16)  NOT NULL CHECK (login_type IN ('STUDENT', 'PARENT', 'TEACHER')),
    password_hash        VARCHAR(120) NOT NULL,
    display_name         VARCHAR(120) NOT NULL,
    role_id              UUID         NOT NULL REFERENCES roles(id),
    must_change_password BOOLEAN      NOT NULL DEFAULT FALSE,
    status               VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING', 'ACTIVE', 'LOCKED', 'REVOKED')),
    failed_attempts      INT          NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ  NULL,
    token_version        BIGINT       NOT NULL DEFAULT 1,
    linked_staff_id      UUID         NULL,
    linked_student_id    UUID         NULL,
    version              BIGINT       NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (email, login_type)
);

CREATE TABLE user_access_groups (
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    access_group_id UUID        NOT NULL REFERENCES access_groups(id) ON DELETE CASCADE,
    assigned_by     VARCHAR(160) NOT NULL,
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, access_group_id)
);

CREATE TABLE invitations (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_type      VARCHAR(20)  NOT NULL CHECK (target_type IN ('PRINCIPAL', 'STAFF', 'STUDENT', 'PARENT')),
    invited_email    VARCHAR(160) NULL,
    display_name     VARCHAR(120) NOT NULL,
    student_id       UUID         NULL,
    scholar_no       VARCHAR(32)  NULL,
    access_groups    VARCHAR(200) NOT NULL DEFAULT '',
    code_hash        VARCHAR(128) NULL,
    status           VARCHAR(20)  NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING', 'EMAIL_VERIFIED', 'LINK_SENT', 'COMPLETED', 'REVOKED', 'EXPIRED')),
    expires_at       TIMESTAMPTZ  NOT NULL,
    attempts         INT          NOT NULL DEFAULT 0,
    invited_by       UUID         NOT NULL REFERENCES users(id),
    revoked_by       UUID         NULL REFERENCES users(id),
    revoke_reason    VARCHAR(240) NULL,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_invitations_email ON invitations (invited_email);
CREATE INDEX idx_invitations_scholar ON invitations (scholar_no, target_type);

CREATE TABLE verification_tokens (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose        VARCHAR(32)  NOT NULL CHECK (purpose IN ('STAFF_NEW_EMAIL', 'STUDENT_EMAIL', 'PARENT_EMAIL', 'RECOVERY_CHANGE_EMAIL')),
    user_id        UUID         NULL REFERENCES users(id) ON DELETE CASCADE,
    invitation_id  UUID         NULL REFERENCES invitations(id) ON DELETE CASCADE,
    target_email   VARCHAR(160) NOT NULL,
    display_name   VARCHAR(120) NULL,
    token_hash     VARCHAR(128) NOT NULL UNIQUE,
    expires_at     TIMESTAMPTZ  NOT NULL,
    confirmed_at   TIMESTAMPTZ  NULL,
    consumed_at    TIMESTAMPTZ  NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE otp_codes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID         NULL REFERENCES users(id) ON DELETE CASCADE,
    invitation_id UUID        NULL REFERENCES invitations(id) ON DELETE CASCADE,
    email        VARCHAR(160) NOT NULL,
    login_type   VARCHAR(16)  NOT NULL CHECK (login_type IN ('STUDENT', 'PARENT', 'TEACHER')),
    purpose      VARCHAR(24)  NOT NULL CHECK (purpose IN ('LOGIN', 'STAFF_INVITE', 'RECOVERY')),
    code_hash    VARCHAR(128) NOT NULL,
    expires_at   TIMESTAMPTZ  NOT NULL,
    attempts     INT          NOT NULL DEFAULT 0,
    last_sent_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    consumed_at  TIMESTAMPTZ  NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_otp_lookup ON otp_codes (email, login_type, purpose);

CREATE TABLE devices (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_code         VARCHAR(16)  NOT NULL UNIQUE,
    user_id             UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hostname            VARCHAR(120) NOT NULL,
    os_info             VARCHAR(120) NOT NULL DEFAULT '',
    last_online_login_at TIMESTAMPTZ NULL,
    last_sync_at        TIMESTAMPTZ  NULL,
    revoked_at          TIMESTAMPTZ  NULL,
    next_receipt_seq    BIGINT       NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE sync_changes (
    server_seq      BIGSERIAL    UNIQUE,
    id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key UUID         NOT NULL UNIQUE,
    entity_type     VARCHAR(48)  NOT NULL,
    entity_id       UUID         NOT NULL,
    operation       VARCHAR(16)  NOT NULL CHECK (operation IN ('UPSERT', 'APPEND', 'DELETE')),
    version         BIGINT       NOT NULL,
    device_id       UUID         NULL REFERENCES devices(id),
    actor_user_id   UUID         NOT NULL REFERENCES users(id),
    payload_json    JSONB        NOT NULL,
    applied_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE sync_conflicts (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type    VARCHAR(48)  NOT NULL,
    entity_id      UUID         NOT NULL,
    device_id      UUID         NULL REFERENCES devices(id),
    submitted_by   UUID         NOT NULL REFERENCES users(id),
    base_version   BIGINT       NOT NULL,
    server_version BIGINT       NOT NULL,
    client_payload JSONB        NOT NULL,
    server_payload JSONB        NOT NULL,
    status         VARCHAR(32)  NOT NULL DEFAULT 'OPEN',
    resolved_by    UUID         NULL REFERENCES users(id),
    resolved_at    TIMESTAMPTZ  NULL,
    note           VARCHAR(300) NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_log (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    log_category  VARCHAR(16)  NOT NULL CHECK (log_category IN ('LOGIN', 'ACTIVITY', 'SYNC', 'ERROR')),
    actor_user_id UUID         NULL,
    actor_email   VARCHAR(160) NOT NULL DEFAULT 'system',
    actor_role    VARCHAR(32)  NOT NULL DEFAULT 'SYSTEM',
    device_id     UUID         NULL,
    action        VARCHAR(64)  NOT NULL,
    module        VARCHAR(48)  NOT NULL,
    record_ref    VARCHAR(120) NOT NULL DEFAULT '',
    severity      VARCHAR(16)  NOT NULL DEFAULT 'INFO',
    details       TEXT         NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_cat_time ON audit_log (log_category, created_at DESC);

-- Seed system roles & access groups (NO user accounts)
INSERT INTO roles (code, description) VALUES
    ('SUPER_ADMIN', 'Full system administration, backups, and log access'),
    ('PRINCIPAL',   'School leadership, staff invitations, and approvals'),
    ('TEACHER',     'Teaching and assigned staff access groups'),
    ('STUDENT',     'Student read-only portal access'),
    ('PARENT',      'Parent read-only portal access for linked ward');

INSERT INTO access_groups (code, label, description) VALUES
    ('TEACHING',          'Teaching',          'Own classes, attendance, marks, homework'),
    ('FEES_MANAGEMENT',   'Fees Management',   'Fees, receipts, vouchers, expenses, payroll, ledgers'),
    ('OFFICE_MANAGEMENT', 'Office Management', 'Admissions, student records, parent accounts, certificates, notices'),
    ('LIBRARY',           'Library',           'Books, issue and return, fines');
