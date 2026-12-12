import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeXmlEntities,
  parseAtomFeed,
  parseRssFeed,
  cleanIeeeDescription
} from '../src/shared/xml.js';

test('decodeXmlEntities decodes named, decimal, and hex entities', () => {
  assert.equal(
    decodeXmlEntities('A &amp; B &lt;3&gt; &quot;hi&quot; &#39;x&#x27; &#8212; end'),
    'A & B <3> "hi" \'x\' — end'
  );
  assert.equal(decodeXmlEntities('<![CDATA[Raw &amp; Text]]>'), 'Raw & Text');
});

test('parseAtomFeed parses arXiv Atom entries with authors, links, categories, and comment', () => {
  const atom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
    <entry>
      <id>http://arxiv.org/abs/2501.01234v1</id>
      <updated>2025-01-05T12:00:00Z</updated>
      <published>2025-01-04T18:00:00Z</published>
      <title>Vision-Language-Action Policy for Dexterous Manipulation</title>
      <summary>We present a real-world robotic manipulation policy. Code at https://github.com/test/vla-demo</summary>
      <author><name>Alice Zhang</name></author>
      <author><name>Bob Li</name></author>
      <arxiv:comment>Accepted to CoRL. Project page: https://vla-demo.github.io</arxiv:comment>
      <arxiv:doi>10.1109/LRA.2025.0001</arxiv:doi>
      <link href="http://arxiv.org/abs/2501.01234v1" rel="alternate" type="text/html"/>
      <link title="pdf" href="http://arxiv.org/pdf/2501.01234v1" rel="related" type="application/pdf"/>
      <category term="cs.RO" scheme="http://arxiv.org/schemas/atom"/>
      <category term="cs.LG" scheme="http://arxiv.org/schemas/atom"/>
    </entry>
  </feed>`;

  const entries = parseAtomFeed(atom);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 'http://arxiv.org/abs/2501.01234v1');
  assert.equal(entries[0].title, 'Vision-Language-Action Policy for Dexterous Manipulation');
  assert.deepEqual(entries[0].authors, ['Alice Zhang', 'Bob Li']);
  assert.equal(entries[0].pdfLink, 'http://arxiv.org/pdf/2501.01234v1');
  assert.deepEqual(entries[0].categories, ['cs.RO', 'cs.LG']);
  assert.equal(entries[0].doi, '10.1109/LRA.2025.0001');
  assert.match(entries[0].comment, /vla-demo\.github\.io/);
});

test('parseRssFeed parses IEEE RA-L RSS items and cleans IEEE HTML description', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/">
    <channel>
      <title>IEEE Robotics and Automation Letters</title>
      <item>
        <title>Whole-Body Control for Humanoid Loco-Manipulation</title>
        <link>https://ieeexplore.ieee.org/document/10801234/</link>
        <guid>10801234</guid>
        <pubDate>Mon, 06 Jan 2025 00:00:00 GMT</pubDate>
        <prism:doi>10.1109/LRA.2025.10801234</prism:doi>
        <description>&lt;p&gt;Authors: Jane Doe; John Smith&lt;/p&gt;&lt;p&gt;Publication Date: 2025&lt;/p&gt;&lt;p&gt;We propose a whole-body control framework on Unitree G1.&lt;/p&gt;</description>
      </item>
    </channel>
  </rss>`;

  const items = parseRssFeed(rss);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Whole-Body Control for Humanoid Loco-Manipulation');
  assert.equal(items[0].doi, '10.1109/LRA.2025.10801234');
  assert.deepEqual(items[0].authors, ['Jane Doe', 'John Smith']);
  assert.equal(items[0].description, 'We propose a whole-body control framework on Unitree G1.');
});

test('cleanIeeeDescription strips nested HTML and IEEE metadata headers', () => {
  const raw = '&lt;p&gt;Authors: A. One, B. Two&lt;/p&gt;&lt;br/&gt;Published in: IEEE T-RO&lt;p&gt;Novel tactile grasping.&lt;/p&gt;';
  assert.equal(cleanIeeeDescription(raw), 'Novel tactile grasping.');
});

test('parseRssFeed strips entity-encoded HTML tags inside title', () => {
  const rss = `<rss version="2.0"><channel><item><title>Policy &lt;i&gt;In-Hand&lt;/i&gt; Control</title><link>https://example.com/1</link></item></channel></rss>`;
  const items = parseRssFeed(rss);
  assert.equal(items[0].title, 'Policy In-Hand Control');
});
