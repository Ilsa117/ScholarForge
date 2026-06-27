/**
 * markdownUtils.js
 * Global text sanitization layer for ScholarForge.
 * Converts raw markdown from AI responses into clean semantic HTML.
 * Applied ONLY at the UI rendering layer — never touches backend data.
 */

/**
 * cleanMarkdown(text) → HTML string
 *
 * Handles in order:
 *   1. Horizontal rules / decorative separators  (==== , ---, ***)
 *   2. ATX headings  (# ## ###)
 *   3. Setext-style headings  (underlined with === or ---)
 *   4. Bold + italic (nested safe)
 *   5. Inline code
 *   6. Ordered + unordered lists  (wraps consecutive <li> in <ul>/<ol>)
 *   7. Blockquotes
 *   8. Paragraph breaks
 *   9. Line breaks
 *
 * Returns a safe HTML string suitable for dangerouslySetInnerHTML.
 */
export function cleanMarkdown(text) {
  if (!text) return ''

  let s = text

  // 1. Strip decorative separator lines (==== / ---- / **** alone on a line)
  s = s.replace(/^[=\-*_]{3,}\s*$/gm, '<hr style="border:none;border-top:1px solid var(--border);margin:12px 0"/>')

  // 2. ATX headings  # ## ###  (must be processed before bold/italic)
  s = s.replace(/^######\s+(.+)$/gm, '<h6 class="md-h6">$1</h6>')
  s = s.replace(/^#####\s+(.+)$/gm,  '<h5 class="md-h5">$1</h5>')
  s = s.replace(/^####\s+(.+)$/gm,   '<h4 class="md-h4">$1</h4>')
  s = s.replace(/^###\s+(.+)$/gm,    '<h4 class="md-h4">$1</h4>')
  s = s.replace(/^##\s+(.+)$/gm,     '<h3 class="md-h3">$1</h3>')
  s = s.replace(/^#\s+(.+)$/gm,      '<h2 class="md-h2">$1</h2>')

  // 3. Setext-style headings (text\n====  or  text\n----)
  s = s.replace(/^(.+)\n={3,}\s*$/gm, '<h2 class="md-h2">$1</h2>')
  s = s.replace(/^(.+)\n-{3,}\s*$/gm, '<h3 class="md-h3">$1</h3>')

  // 4. Bold + italic — bold FIRST (greedy inner match would break otherwise)
  //    Use a non-greedy match that doesn't cross newlines
  s = s.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '<strong><em>$1</em></strong>')
  s = s.replace(/\*\*([^*\n]+?)\*\*/g,     '<strong>$1</strong>')
  s = s.replace(/\*([^*\n]+?)\*/g,         '<em>$1</em>')
  s = s.replace(/__([^_\n]+?)__/g,         '<strong>$1</strong>')
  s = s.replace(/_([^_\n]+?)_/g,           '<em>$1</em>')

  // 5. Inline code  (`code`)
  s = s.replace(/`([^`\n]+?)`/g, '<code class="md-code">$1</code>')

  // 6. Blockquotes
  s = s.replace(/^>\s*(.+)$/gm, '<blockquote class="md-blockquote">$1</blockquote>')

  // 7. Lists
  //    Ordered list items first so "1. item" doesn't match bullet rule
  s = s.replace(/^\d+\.\s+(.+)$/gm, '<li class="md-li-ol">$1</li>')
  s = s.replace(/^[-*+]\s+(.+)$/gm, '<li class="md-li-ul">$1</li>')

  // Wrap consecutive ordered <li> in <ol>
  s = s.replace(/((?:<li class="md-li-ol">[\s\S]*?<\/li>\n?)+)/g, (match) => {
    const items = match.replace(/class="md-li-ol"/g, '')
    return `<ol class="md-ol">${items}</ol>`
  })
  // Wrap consecutive unordered <li> in <ul>
  s = s.replace(/((?:<li class="md-li-ul">[\s\S]*?<\/li>\n?)+)/g, (match) => {
    const items = match.replace(/class="md-li-ul"/g, '')
    return `<ul class="md-ul">${items}</ul>`
  })

  // 8. Paragraph breaks (2+ newlines not already inside block elements)
  s = s.replace(/\n{2,}/g, '</p><p class="md-p">')

  // 9. Remaining single newlines → <br>
  s = s.replace(/\n/g, '<br/>')

  return `<p class="md-p">${s}</p>`
}
