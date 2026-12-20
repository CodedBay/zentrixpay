-- Issue #470: providers can opt out of listing/ownership notification emails.
ALTER TABLE "publishers" ADD COLUMN IF NOT EXISTS "notifications_opt_out" boolean DEFAULT false NOT NULL;
