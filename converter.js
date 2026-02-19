import MarkdownIt from 'markdown-it';
import sanitizeHtml from 'sanitize-html';
import * as cheerio from 'cheerio';

// Initialize markdown-it
const md = new MarkdownIt({
  html: true, // Enable HTML tags in source
  linkify: true, // Autoconvert URL-like text to links
  typographer: true // Enable some language-neutral replacement and quotes beautification
});

/**
 * Sanitize HTML to prevent XSS attacks
 */
function sanitize(html) {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      'img', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'section', 'center', 'span'
    ]),
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      '*': ['class', 'style', 'id'],
      'img': ['src', 'alt', 'title', 'style'],
      'a': ['href', 'title', 'target'],
      'section': ['class']
    },
    allowedStyles: {
      '*': {
        // Allow specific CSS properties
        'color': [/^#[0-9a-f]{3,6}$/i, /^rgb\(/i],
        'background': [/^#[0-9a-f]{3,6}$/i, /^rgb\(/i],
        'background-color': [/^#[0-9a-f]{3,6}$/i, /^rgb\(/i],
        'font-size': [/^[0-9]+(px|em|rem|%|pt)?$/],
        'font-weight': [/^(normal|bold|[1-9]00)$/],
        'text-align': [/^(left|right|center|justify)$/],
        'text-decoration': [/^(none|underline|line-through)$/],
        'margin': [/^[0-9]+(px|em|rem|%|pt|auto)?(\s+[0-9]+(px|em|rem|%|pt|auto)?)?$/],
        'padding': [/^[0-9]+(px|em|rem|%|pt)?(\s+[0-9]+(px|em|rem|%|pt)?)?$/],
        'border': [/^.*$/],
        'display': [/^(block|inline|inline-block|table|flex|none)$/],
        'line-height': [/^[0-9]+(\.[0-9]+)?(px|em|rem|%|)?$/],
        'letter-spacing': [/^[0-9]+(px|em|rem)?$/]
      }
    }
  });
}

/**
 * WeChat inline styles for different HTML elements (legacy)
 */
const WECHAT_STYLES_CLASSIC = {
  h1: 'display: table; padding: 0px 1em; border-bottom: 2px solid rgb(250, 81, 81); margin-right: auto; margin-bottom: 1em; margin-left: auto; color: rgb(63, 63, 63); font-size: 19.2px; text-align: center; margin-top: 0px !important;',
  h2: 'display: table; padding: 0px 0.2em; margin: 4em auto 2em; color: rgb(255, 255, 255); background: rgb(250, 81, 81); font-size: 19.2px; text-align: center;',
  h3: 'padding-left: 8px; border-left: 3px solid rgb(250, 81, 81); margin: 2em 8px 0.75em 0px; color: rgb(63, 63, 63); font-size: 17.6px; line-height: 1.2;',
  h4: 'margin: 2em 8px 0.5em; color: rgb(250, 81, 81);',
  p: 'margin: 1.5em 8px; letter-spacing: 0.1em; color: rgb(63, 63, 63);',
  blockquote: 'padding: 1em; border-left: 4px solid rgb(250, 81, 81); border-radius: 6px; color: rgb(63, 63, 63); background: rgb(247, 247, 247); margin-bottom: 1em;',
  'code.inline': 'font-size: 14.4px; color: rgb(221, 17, 68); background: rgba(27, 31, 35, 0.05); padding: 3px 5px; border-radius: 4px;',
  pre: 'color: rgb(201, 209, 217); background-color: rgb(13, 17, 23); font-size: 14.4px; overflow-x: auto; line-height: 1.5; margin: 10px 8px; padding: 0px !important;',
  ul: 'list-style-type: circle;',
  ol: 'padding-left: 1em; color: rgb(63, 63, 63);',
  li: 'margin: 0.5em 0;',
  strong: 'color: rgb(250, 81, 81); font-weight: bold; font-size: inherit;',
  em: 'font-size: inherit;',
  a: 'color: rgb(87, 107, 149); text-decoration-line: none;',
  table: 'border-collapse: collapse; width: 100%; margin: 1.5em 0;',
  th: 'border-color: rgb(223, 223, 223); padding: 0.25em 0.5em; word-break: keep-all; background: rgba(0, 0, 0, 0.05); font-weight: bold;',
  td: 'border-color: rgb(223, 223, 223); padding: 0.25em 0.5em; word-break: keep-all;',
  hr: 'border: none; border-top: 1px solid rgb(223, 223, 223); margin: 2em 0;'
};

/**
 * Cyberpunk style (blue/white/purple)
 */
const WECHAT_STYLES_CYBERPUNK = {
  h1: 'display: table; padding: 0px 0.6em; border-bottom: 2px solid rgb(102, 227, 255); margin-right: auto; margin-bottom: 1em; margin-left: auto; color: rgb(246, 247, 255); font-size: 20px; text-align: center; margin-top: 0px !important; text-shadow: 0 0 6px rgba(102, 227, 255, 0.6);',
  h2: 'display: table; padding: 0.15em 0.6em; margin: 3.5em auto 1.5em; color: rgb(255, 255, 255); background: linear-gradient(90deg, rgb(98, 83, 255), rgb(46, 200, 255)); font-size: 18.4px; text-align: center; letter-spacing: 0.08em;',
  h3: 'padding-left: 10px; border-left: 3px solid rgb(171, 121, 255); margin: 2em 8px 0.75em 0px; color: rgb(216, 211, 255); font-size: 16.8px; line-height: 1.2;',
  h4: 'margin: 2em 8px 0.5em; color: rgb(102, 227, 255);',
  p: 'margin: 1.5em 8px; letter-spacing: 0.08em; color: rgb(233, 236, 255);',
  blockquote: 'padding: 1em; border-left: 4px solid rgb(102, 227, 255); border-radius: 6px; color: rgb(226, 232, 255); background: rgba(98, 83, 255, 0.12); margin-bottom: 1em;',
  'code.inline': 'font-size: 14.4px; color: rgb(151, 231, 255); background: rgba(98, 83, 255, 0.12); padding: 3px 5px; border-radius: 4px;',
  pre: 'color: rgb(214, 226, 255); background-color: rgb(12, 16, 34); font-size: 14.2px; overflow-x: auto; line-height: 1.5; margin: 10px 8px; padding: 0px !important; border: 1px solid rgba(98, 83, 255, 0.35);',
  ul: 'list-style-type: circle;',
  ol: 'padding-left: 1em; color: rgb(226, 232, 255);',
  li: 'margin: 0.5em 0;',
  strong: 'color: rgb(171, 121, 255); font-weight: bold; font-size: inherit;',
  em: 'font-size: inherit; color: rgb(102, 227, 255);',
  a: 'color: rgb(102, 227, 255); text-decoration-line: none;',
  table: 'border-collapse: collapse; width: 100%; margin: 1.5em 0; border: 1px solid rgba(98, 83, 255, 0.35);',
  th: 'border-color: rgba(102, 227, 255, 0.4); padding: 0.25em 0.5em; word-break: keep-all; background: rgba(98, 83, 255, 0.18); font-weight: bold; color: rgb(233, 236, 255);',
  td: 'border-color: rgba(102, 227, 255, 0.35); padding: 0.25em 0.5em; word-break: keep-all; color: rgb(226, 232, 255);',
  hr: 'border: none; border-top: 1px solid rgba(102, 227, 255, 0.35); margin: 2em 0;'
};

const WECHAT_STYLE_SETS = {
  classic: WECHAT_STYLES_CLASSIC,
  cyberpunk: WECHAT_STYLES_CYBERPUNK
};

/**
 * Apply WeChat inline styles to HTML elements
 */
function applyWeChatStyles(html, styleName = 'cyberpunk') {
  const styles = WECHAT_STYLE_SETS[styleName] || WECHAT_STYLES_CYBERPUNK;
  const $ = cheerio.load(html);

  // Apply styles to headings
  $('h1').attr('style', styles.h1).addClass('h1');
  $('h2').attr('style', styles.h2).addClass('h2');
  $('h3').attr('style', styles.h3).addClass('h3');
  $('h4').attr('style', styles.h4).addClass('h4');

  // Apply styles to paragraphs
  $('p').each(function() {
    const $p = $(this);
    // Skip if it's a wrapper p with zero font-size
    if (!$p.attr('style')?.includes('font-size: 0px')) {
      $p.attr('style', styles.p).addClass('p');
    }
  });

  // Apply styles to blockquotes
  $('blockquote').attr('style', styles.blockquote).addClass('blockquote');
  $('blockquote p').attr('style', 'font-size: 1em; letter-spacing: 0.1em; margin-top: 0px; margin-bottom: 0px;');

  // Apply styles to code
  $('code').each(function() {
    const $code = $(this);
    if ($code.parent().is('pre')) {
      // Code inside pre block - handled by pre style
    } else {
      // Inline code
      $code.attr('style', styles['code.inline']).addClass('codespan');
    }
  });

  // Apply styles to pre blocks
  $('pre').attr('style', styles.pre).addClass('hljs code__pre');

  // Apply styles to lists
  $('ul').attr('style', styles.ul).addClass('ul list-paddingleft-2');
  $('ol').attr('style', styles.ol).addClass('ol list-paddingleft-2');
  $('li').attr('style', styles.li);

  // Apply styles to text formatting
  $('strong').attr('style', styles.strong).addClass('strong');
  $('em').attr('style', styles.em).addClass('em');

  // Apply styles to links
  $('a').attr('style', styles.a);

  // Apply styles to tables
  $('table').attr('style', styles.table).addClass('preview-table');
  $('th').attr('style', styles.th).addClass('th');
  $('td').attr('style', styles.td).addClass('td');

  // Apply styles to horizontal rules
  $('hr').attr('style', styles.hr);

  // Wrap everything in section tag for WeChat
  const content = $('body').html() || html;
  return `<section>${content}</section>`;
}

/**
 * Convert Markdown to WeChat-compatible HTML
 * @param {string} markdown - The markdown content to convert
 * @returns {Promise<string>} The converted HTML string
 */
export async function convertToWeChatHtml(markdown, options = {}) {
  const styleName = options.style || 'cyberpunk';
  // Convert markdown to HTML
  const html = md.render(markdown);

  // Sanitize HTML for security
  const sanitizedHtml = sanitize(html);

  // Apply WeChat inline styles to HTML elements
  const styledHtml = applyWeChatStyles(sanitizedHtml, styleName);

  // Remove newlines to make HTML compact, but preserve newlines in <pre> tags
  const preBlocks = [];
  let htmlWithPlaceholders = styledHtml.replace(/<pre[^>]*>[\s\S]*?<\/pre>/g, (match) => {
    preBlocks.push(match);
    return `__PRE_BLOCK_${preBlocks.length - 1}__`;
  });

  // Remove newlines outside of pre blocks
  const compactHtml = htmlWithPlaceholders.replace(/\n/g, '');

  // Restore pre blocks
  const finalHtml = compactHtml.replace(/__PRE_BLOCK_(\d+)__/g, (match, index) => {
    return preBlocks[parseInt(index)];
  });

  return finalHtml;
}
