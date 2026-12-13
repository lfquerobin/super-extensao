// Streaming Netscape bookmark reader for service workers. No DOM or network.
const { Parser } = require("htmlparser2");
const { LIMITS, normalizeUrl, fail } = require("./tree.cjs");

function parseHtml(content) {
  const invalid = () => fail("SyncInvalidFile");
  if (typeof content !== "string" || !/^\s*<!DOCTYPE NETSCAPE-Bookmark-file-1>/i.test(content)) invalid();
  if (new TextEncoder().encode(content).length > LIMITS.bytes) fail("SyncFileTooLarge");
  const root = {kind:"folder", title:"", children:[], highestId:0};
  const stack = [];
  let started=false, count=0, pending, label, entry=false;
  new Parser({
    oncomment(value) {
      const id = value.match(/^-?\s*highestId\s*:\s*(\d+)\s*:/);
      if (id) root.highestId = Number(id[1]);
    },
    onopentag(name, attrs) {
      if (name === "dl") {
        if (label || entry || (started && !pending)) invalid();
        stack.push(pending || root);
        started=true;
        pending=null;
        if (stack.length > LIMITS.depth) fail("SyncTreeTooLarge");
      } else if (name === "dt") {
        if (!stack.length || entry || label || pending) invalid();
        entry=true;
      } else if (name === "h3" || name === "a") {
        if (!entry || label) invalid();
        if (++count > LIMITS.nodes) fail("SyncTreeTooLarge");
        const node = {id:attrs.id || undefined, title:""};
        if (name === "h3") Object.assign(node,{kind:"folder",children:[]});
        else Object.assign(node,{kind:"bookmark",url:normalizeUrl(attrs.href)});
        stack.at(-1).children.push(node);
        label = {name,node};
        entry=false;
      }
    },
    ontext(text) { if (label) label.node.title += text; },
    onclosetag(name, implicit) {
      if (name === "dl") {
        if (implicit || pending || entry || label || !stack.pop()) invalid();
      } else if (name === label?.name) {
        if (implicit) invalid();
        if (name === "h3") pending = label.node;
        label=null;
      }
    },
  }).end(content);
  if (!started || stack.length || pending || label || entry) invalid();
  return root;
}

function serializeHtml(tree, highestId) {
  const lines = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<!--- highestId :' + highestId + ': for Super Extensão -->'];
  const escape = value => String(value).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  function list(folder) {
    lines.push("<DL><p>");
    for (const item of folder.children) {
      const id = ' ID="' + escape(item.id) + '"';
      if (item.kind === "folder") {
        lines.push("<DT><H3"+id+">"+escape(item.title)+"</H3>");
        list(item);
      } else lines.push('<DT><A HREF="'+escape(item.url)+'" TAGS=""'+id+'>'+escape(item.title)+'</A>');
    }
    lines.push("</DL><p>");
  }
  list(tree);
  return lines.join("\n")+"\n";
}
module.exports = {parseHtml,serializeHtml};
