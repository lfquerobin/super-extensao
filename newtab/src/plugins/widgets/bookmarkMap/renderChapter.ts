import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";

const parser = new MarkdownIt({ html: false }).use(footnote);
// Markdown normally collapses a tab-indented continuation into the previous
// line. Split prose before inline parsing, leaving lists and code blocks alone.
parser.core.ruler.before("inline", "reader-tabs", state => {
  let lines: string[] | undefined;
  state.tokens = state.tokens.flatMap((token, i, tokens) => {
    // A document indented from the first line becomes a single Markdown
    // code block. Preserve its formatting and expose the tab boundaries.
    if (token.type === "code_block" && token.map) {
      lines ??= state.src.split("\n");
      if (/^ *\t/.test(lines[token.map[0]])) token.attrSet("data-tab-lines", "");
    }
    if (token.type !== "inline" || token.level !== 1 || tokens[i - 1]?.type !== "paragraph_open" ||
        !token.content.includes("\t")) return [token];
    const parts = token.content.split(/\n *\t[ \t]*/);
    if (parts.length < 2) return [token];
    const result = [token];
    token.content = parts[0];
    for (const part of parts.slice(1)) {
      const inline = new state.Token("inline", "", 0);
      inline.content = part;
      inline.children = [];
      inline.level = token.level;
      result.push(new state.Token("paragraph_close", "p", -1), new state.Token("paragraph_open", "p", 1), inline);
    }
    return result;
  });
});
parser.renderer.rules.image = (tokens, index) => {
  const image = tokens[index];
  return '<img loading="lazy" alt="' + parser.utils.escapeHtml(image.content) +
    '" data-file="' + parser.utils.escapeHtml(image.attrGet("src") || "") + '">';
};
export function renderChapter(source: string) {
  return parser.render(source);
}
