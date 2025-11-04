-- One-time migration: replace 'applicant' with 'user' in users.roles JSON arrays
-- SQL Server JSON update pattern via string replace (roles is stored as NVARCHAR JSON)

-- Preview counts
SELECT COUNT(*) AS affected
FROM users
WHERE roles LIKE '%"applicant"%';

-- Perform replacement
UPDATE users
SET roles = REPLACE(CAST(roles AS NVARCHAR(MAX)), '"applicant"', '"user"'),
    updated_at = GETUTCDATE()
WHERE roles LIKE '%"applicant"%';

-- Optional: ensure unique entries (manual review if duplicates arise)
-- (If roles could contain both "applicant" and "user" already, deduplication can be handled in app layer on next login.)


