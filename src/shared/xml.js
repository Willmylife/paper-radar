const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  times: '×',
  minus: '−'
};

export function decodeXmlEntities(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => {
      const lower = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
        ? NAMED_ENTITIES[lower]
        : full;
    });
}

function stripTags(str) {
  if (!str) return '';
  return str.replace(/<[^>]+>/g, ' ');
}

function normalizeWhitespace(str) {
  return String(str || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapCdata(str) {
  if (!str) return '';
  return str.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function extractTagText(block, tagNames) {
  const names = Array.isArray(tagNames) ? tagNames : [tagNames];
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const m = block.match(re);
    if (m) {
      const decoded = decodeXmlEntities(stripTags(unwrapCdata(m[1])));
      return normalizeWhitespace(stripTags(decoded));
    }
  }
  return '';
}

function extractRawTagText(block, tagNames) {
  const names = Array.isArray(tagNames) ? tagNames : [tagNames];
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const m = block.match(re);
    if (m) {
      return unwrapCdata(m[1]).trim();
    }
  }
  return '';
}

function extractAllTagTexts(block, tagName) {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi');
  const results = [];
  let m;
  while ((m = re.exec(block)) !== null) {
    const decoded = decodeXmlEntities(stripTags(unwrapCdata(m[1])));
    const val = normalizeWhitespace(stripTags(decoded));
    if (val) results.push(val);
  }
  return results;
}

function parseAttributes(attrStr) {
  const attrs = {};
  if (!attrStr) return attrs;
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

export function cleanIeeeDescription(rawDesc) {
  if (!rawDesc || typeof rawDesc !== 'string') return '';
  let text = unwrapCdata(rawDesc);
  // IEEE RSS often entity-encodes HTML tags like &lt;p&gt; or &lt;br/&gt;
  text = decodeXmlEntities(text);
  // Decode once more in case of double-encoded entities inside HTML
  text = decodeXmlEntities(text);
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(?:p|div|li)(?:\s[^>]*)?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  // Remove IEEE boilerplate lines (Publication year, authors prefix, DOI/URL lines)
  const lines = text
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean)
    .filter((line) => !/^Authors?:/i.test(line))
    .filter((line) => !/^Publication Date:/i.test(line))
    .filter((line) => !/^Published in:/i.test(line))
    .filter((line) => !/^Date of Publication:/i.test(line))
    .filter((line) => !/^DOI:\s*10\./i.test(line));

  return normalizeWhitespace(lines.join(' '));
}

export function parseAtomFeed(xmlString) {
  if (!xmlString || typeof xmlString !== 'string') return [];
  const entries = [];
  const entryRe = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
  let m;

  while ((m = entryRe.exec(xmlString)) !== null) {
    const block = m[1];
    const id = extractTagText(block, 'id');
    const title = extractTagText(block, 'title');
    const summary = extractTagText(block, ['summary', 'content']);
    const published = extractTagText(block, ['published', 'updated']);
    const updated = extractTagText(block, 'updated');
    const comment = extractTagText(block, ['arxiv:comment', 'comment']);
    const doi = extractTagText(block, ['arxiv:doi', 'doi']);
    const journalRef = extractTagText(block, ['arxiv:journal_ref', 'journal_ref']);

    // Authors: <author><name>...</name></author>
    const authors = [];
    const authorRe = /<author(?:\s[^>]*)?>([\s\S]*?)<\/author>/gi;
    let am;
    while ((am = authorRe.exec(block)) !== null) {
      const name = extractTagText(am[1], 'name');
      if (name) authors.push(name);
    }

    // Links: <link .../>
    const links = [];
    const linkRe = /<link\s+([^>]*?)\/?>(?:<\/link>)?/gi;
    let lm;
    while ((lm = linkRe.exec(block)) !== null) {
      const attrs = parseAttributes(lm[1]);
      if (attrs.href) {
        links.push({
          href: attrs.href,
          rel: attrs.rel || 'alternate',
          type: attrs.type || '',
          title: attrs.title || ''
        });
      }
    }

    // Categories: <category term="cs.RO" .../>
    const categories = [];
    const catRe = /<category\s+([^>]*?)\/?>(?:<\/category>)?/gi;
    let cm;
    while ((cm = catRe.exec(block)) !== null) {
      const attrs = parseAttributes(cm[1]);
      if (attrs.term) categories.push(attrs.term);
    }

    const alternateLink = links.find((l) => l.rel === 'alternate')?.href || links[0]?.href || id;
    const pdfLink =
      links.find((l) => l.title === 'pdf' || l.type === 'application/pdf')?.href || '';

    entries.push({
      id,
      title,
      summary,
      published,
      updated,
      authors,
      links,
      link: alternateLink,
      pdfLink,
      categories,
      comment,
      doi,
      journalRef
    });
  }

  return entries;
}

export function parseRssFeed(xmlString) {
  if (!xmlString || typeof xmlString !== 'string') return [];
  const items = [];
  const itemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m;

  while ((m = itemRe.exec(xmlString)) !== null) {
    const block = m[1];
    const title = extractTagText(block, 'title');
    const link = extractTagText(block, 'link');
    const guid = extractTagText(block, 'guid') || link;
    const rawDesc = extractRawTagText(block, ['content:encoded', 'description', 'summary']);
    const description = cleanIeeeDescription(rawDesc);
    const pubDate = extractTagText(block, ['pubDate', 'dc:date', 'published', 'updated']);

    // Authors from dc:creator, author, or "Authors: ..." inside rawDesc
    let authors = extractAllTagTexts(block, 'dc:creator');
    if (authors.length === 0) {
      authors = extractAllTagTexts(block, 'author');
    }
    if (authors.length === 1 && authors[0].includes(',')) {
      // Sometimes dc:creator is a comma- or semicolon-separated list
      if (authors[0].includes(';')) {
        authors = authors[0].split(';').map((s) => s.trim()).filter(Boolean);
      }
    }
    if (authors.length === 0 && rawDesc) {
      const decoded = decodeXmlEntities(decodeXmlEntities(rawDesc)).replace(/<[^>]+>/g, '\n');
      const authorLine = decoded.match(/Authors?:\s*([^\r\n]+)/i);
      if (authorLine) {
        authors = authorLine[1]
          .split(/;|,\s*(?=[A-Z])/)
          .map((s) => normalizeWhitespace(s))
          .filter(Boolean);
      }
    }

    const categories = extractAllTagTexts(block, 'category');
    let doi = extractTagText(block, ['prism:doi', 'dc:identifier', 'doi']);
    if (doi && !doi.includes('10.')) {
      doi = '';
    }
    if (!doi) {
      const doiMatch = (block + ' ' + link).match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
      if (doiMatch) doi = doiMatch[1];
    }

    items.push({
      guid,
      title,
      link,
      description,
      rawDescription: rawDesc,
      pubDate,
      authors,
      categories,
      doi
    });
  }

  return items;
}
