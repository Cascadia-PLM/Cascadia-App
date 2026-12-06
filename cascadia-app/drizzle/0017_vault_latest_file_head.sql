-- A released branch can promote a file row that is newer than the main head
-- of the same file. Without demoting that main head, both rows are marked
-- is_latest_version and the item lists the drawing twice, with the older
-- bytes potentially winning by row order. Keep the newest branchless head for
-- each (item, original file name), and demote the older duplicates to history.
WITH ranked AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY item_id, lower(original_file_name), COALESCE(applicability, '{}'::jsonb)
      ORDER BY uploaded_at DESC, file_version DESC, id DESC
    ) AS rn
  FROM vault_files
  WHERE is_latest_version = true
    AND deleted_at IS NULL
    AND branch_id IS NULL
)
UPDATE vault_files AS v
SET
  is_latest_version = false,
  is_checked_out = false,
  checked_out_by = NULL,
  checked_out_at = NULL,
  is_item_thumbnail = false,
  is_primary_model = false
FROM ranked AS r
WHERE v.id = r.id
  AND r.rn > 1;
-- Enforce the invariant for main heads. Branch copies may legitimately keep a
-- main head alongside their own branch row; once promoted, the partial unique
-- index refuses a second branchless latest for the same item/file/variant.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vault_files_one_latest_main_head
  ON vault_files (
    item_id,
    lower(original_file_name),
    COALESCE(applicability, '{}'::jsonb)
  )
  WHERE is_latest_version = true
    AND deleted_at IS NULL
    AND branch_id IS NULL;