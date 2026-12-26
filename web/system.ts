/** What the computer Agine runs on calls these. The server puts AGINE_WINDOWS in when it bundles the page. */
const windows = Boolean(process.env.AGINE_WINDOWS);
export const TRASH = windows ? "Recycle Bin" : "Trash", FILES = windows ? "Explorer" : "Finder", COMPUTER = windows ? "PC" : "Mac", TERMINAL = windows ? "PowerShell" : "the Terminal app";
export const PUT_BLENDER = windows ? "run its installer" : "drag it into Applications";
