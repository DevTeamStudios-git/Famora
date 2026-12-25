-- Notebook: revisions for offline sync, locked notes and the commenter role.
-- Only adds to the schema; existing notes are not rewritten.

-- AlterTable
ALTER TABLE "notebook_pages" ADD COLUMN "rev" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "sealed" JSONB;

-- AlterTable
ALTER TABLE "notebook_page_versions" ADD COLUMN "sealed" JSONB,
ADD COLUMN "rev" INTEGER;

-- AlterTable
ALTER TABLE "shared_page_grants" ADD COLUMN "canComment" BOOLEAN NOT NULL DEFAULT false;

-- Every way of writing a note counts, including a server that is still on the
-- previous release: devices rely on `rev` to notice a change.
CREATE FUNCTION "notebook_page_next_rev"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW."rev" := OLD."rev" + 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "notebook_page_next_rev" BEFORE UPDATE ON "notebook_pages"
  FOR EACH ROW EXECUTE FUNCTION "notebook_page_next_rev"();
