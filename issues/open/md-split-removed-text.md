# Code and Preview: the removed text does not show in the preview

Code and Preview renders the new version with its added and changed blocks and words marked (`richSource(…, 'new')`),
not the removed text: a change that only removes lines shows nothing in the preview, though the unified code beside it
shows the removed lines. The one-side Preview puts them back, struck through (`richSource(…, 'new', true)`); doing so
here too would show the review, but the preview would no longer be the file as it renders, and its source lines would
have gaps the scrolling skips (lines put back map to 0). Decide which reads better while editing.
