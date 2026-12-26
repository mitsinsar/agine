/** What the computer Agine runs on calls these. The server puts AGINE_WINDOWS in when it bundles the page. */
const windows = Boolean(process.env.AGINE_WINDOWS);
export const TRASH = windows ? "Recycle Bin" : "Trash", FILES = windows ? "Explorer" : "Finder";
