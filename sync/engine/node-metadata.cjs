const mapFields = ["openPrivately","orderMode","folderIcon","folderColor","openCount"];
const tabFields = ["tabPinned","tabActive","groupColor","groupCollapsed"];
const metadata = [...mapFields,...tabFields];
const folderIcons = ["folder","book-open","briefcase","star","music","heart"];
const folderColors = ["Default","Blue","Orange","Green","Purple","Pink"];
const groupColors = ["grey","blue","red","yellow","green","pink","purple","cyan","orange"];
const additional = {
  folderIcon: (node,value) => node.kind === "folder" && folderIcons.includes(value),
  folderColor: (node,value) => node.kind === "folder" && folderColors.includes(value),
  openCount: (_node,value) => Number.isSafeInteger(value) && value > 0,
  tabPinned: (node,value) => node.kind === "bookmark" && typeof value === "boolean",
  tabActive: (node,value) => node.kind === "bookmark" && value === true,
  groupColor: (node,value) => node.kind === "folder" && groupColors.includes(value),
  groupCollapsed: (node,value) => node.kind === "folder" && typeof value === "boolean",
};

function pick(source, fields = metadata) {
  return Object.fromEntries(fields.filter(key=>source[key] !== undefined).map(key=>[key,source[key]]));
}

module.exports = {mapFields,tabFields,metadata,additional,pick};
