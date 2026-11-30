# Undo after a folder's file opens against its first read

A folder's file is edited on its own; the first edit opens it against its first read, in the diff viewer, with a new
model holding the edit (`onPlainEdited` in js/main.js). Undo there does not reach the keys typed in the file on its own
before the switch (they were in the other model): Rollback, or deleting them, is the way back. The diff could take over
the file's own model, or replay its undo stack.
