-- Account deletion (M-D2). deletion_requested_at is the lock marker: set means sign-in and profile access refuse.
ALTER TABLE app_user ADD COLUMN deletion_requested_at TIMESTAMP WITH TIME ZONE NULL;

-- The job outlives the profile, so it holds only the user's UUID, timestamps and counters. No foreign key to
-- app_user (the row is deleted last), and no personal field of any kind. last_error holds a step name and an HTTP
-- status or exception class, never a response body or an identifier.
CREATE TABLE account_deletion (
    user_id          UUID PRIMARY KEY,
    requested_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    auth_done_at     TIMESTAMP WITH TIME ZONE NULL,
    diary_done_at    TIMESTAMP WITH TIME ZONE NULL,
    health_done_at   TIMESTAMP WITH TIME ZONE NULL,
    food_done_at     TIMESTAMP WITH TIME ZONE NULL,
    sweep_after      TIMESTAMP WITH TIME ZONE NOT NULL,
    completed_at     TIMESTAMP WITH TIME ZONE NULL,
    attempts         INTEGER NOT NULL DEFAULT 0,
    next_attempt_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    last_error       TEXT NULL
);

CREATE INDEX account_deletion_due_idx ON account_deletion (completed_at, next_attempt_at);
