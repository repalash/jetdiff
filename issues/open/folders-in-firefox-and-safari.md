# Local folders in real Firefox, Safari and iPhone browsers

The read-only mode (a webkitdirectory input) is tested in Chromium with `showDirectoryPicker` removed
(tests/folder.spec.js), not in Firefox, Safari or on an iPhone. To check there: that the input picks a folder (Safari on
iOS and iPadOS may pick files only: they then open as a folder named "Files picked"), the browser's own question before
it hands over many files, the `cancel` event when the choice is cancelled (the start page waits on nothing otherwise),
Download of one file and of a .zip, and the question when leaving the page with edits not downloaded.
