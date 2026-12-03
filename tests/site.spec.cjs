const { test: base, expect } = require('@playwright/test');

const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await use(page);
    expect(errors, 'No uncaught browser JavaScript errors').toEqual([]);
  },
});
const pages = [
  'index.html', 'spectrum.html', 'prism.html', 'factory.html', 'aperture.html', 'solutions.html',
  'proof.html', 'pricing.html', 'resources.html', 'engineers.html',
];

async function open(page, file) {
  const response = await page.goto('/' + file);
  expect(response.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page).toHaveTitle(/Lightyear/);
}

async function noHorizontalScroll(page) {
  const result = await page.evaluate(() => {
    const outside = [];
    const scrollers = [];
    for (const element of document.querySelectorAll('body *')) {
      // These table headings are deliberately visually clipped, but retained
      // for screen readers while mobile cells show their column labels.
      const heading = element.closest('.mobile-card-table thead');
      if (heading && getComputedStyle(heading).clipPath === 'inset(50%)') continue;
      const box = element.getBoundingClientRect();
      // SVG drawing coordinates can extend beyond their clipped viewport.
      // Check that viewport itself, plus document and nested scrolling below.
      const svg = element.ownerSVGElement;
      if (svg && ['hidden', 'clip'].includes(getComputedStyle(svg).overflow)) continue;
      if (box.width > 0 && (box.left < -1 || box.right > innerWidth + 1)) {
        outside.push(element.tagName + '#' + element.id);
      }
      if (element.clientWidth > 0 &&
          element.scrollWidth > element.clientWidth + 1 &&
          ['auto', 'scroll'].includes(getComputedStyle(element).overflowX)) {
        scrollers.push(element.tagName + '#' + element.id);
      }
    }
    return {
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      outside,
      scrollers,
    };
  });
  expect(result.document, 'Document must fit viewport').toBeLessThanOrEqual(result.viewport);
  expect(result.body, 'Body must fit viewport').toBeLessThanOrEqual(result.viewport);
  expect(result.outside, 'Visible content must fit viewport').toEqual([]);
  expect(result.scrollers, 'No nested horizontal scrolling').toEqual([]);
}

for (const file of pages) {
  test(file + ' renders without horizontal scrolling', async ({ page }, testInfo) => {
    await open(page, file);
    try {
      await noHorizontalScroll(page);
    } finally {
      if (file === 'spectrum.html') {
        const phone = page.viewportSize().width === 375;
        const player = page.locator('.lysp');
        await player.getByRole('button', { name: 'Pause animation' }).click();
        await player.evaluate((element, fraction) => {
          for (const animation of element.getAnimations({ subtree: true })) {
            animation.currentTime = animation.effect.getTiming().duration * fraction;
          }
        }, phone ? 0.78 : 0.5);
        if (phone) {
          const code = player.locator('.lysp-code');
          const overlay = code.locator('.ed');
          await expect(overlay).toHaveCSS('opacity', '1');
          await expect(code).toHaveCSS('white-space', 'pre');
          await expect(overlay.locator('.lysp-edit-tag')).toBeHidden();
          const boxes = await overlay.evaluate(edit => {
            const row = edit.parentElement;
            const compute = row.previousElementSibling.getBoundingClientRect();
            const next = row.nextElementSibling.getBoundingClientRect();
            return {
              editBottom: edit.getBoundingClientRect().bottom,
              nextTop: next.top,
              computeHeight: compute.height,
              lineHeight: parseFloat(getComputedStyle(row).lineHeight),
            };
          });
          expect(boxes.editBottom).toBeLessThanOrEqual(boxes.nextTop);
          expect(boxes.computeHeight).toBeCloseTo(boxes.lineHeight, 1);
          await noHorizontalScroll(page);
        } else {
          await expect(player.locator('.s-obs')).toHaveCSS('opacity', '1');
        }
      }
      const screenshot = testInfo.outputPath(testInfo.project.name + '-' + file.replace('.html', '.png'));
      await page.screenshot({ path: screenshot, fullPage: true });
      await testInfo.attach('full-page', {
        path: screenshot,
        contentType: 'image/png',
      });
    }
  });

  test(file + ' Products menu has exactly four product links and closes without overflow', async ({ page }, testInfo) => {
    await open(page, file);
    const menu = page.locator('details.lynav');
    await expect(menu).toHaveCount(1);
    await expect(menu).not.toHaveAttribute('open', '');
    await noHorizontalScroll(page);
    await menu.locator('summary').click();
    await expect(menu).toHaveAttribute('open', '');
    const links = menu.getByRole('link');
    await expect(links).toHaveCount(4);
    for (const [index, label, target] of [
      [0, 'Lightyear Factory', 'factory.html'],
      [1, 'Lightyear Spectrum', 'spectrum.html'],
      [2, 'Lightyear Prism', 'prism.html'],
      [3, 'Lightyear Aperture', 'aperture.html'],
    ]) {
      await expect(links.nth(index)).toBeVisible();
      await expect(links.nth(index)).toContainText(label);
      await expect(links.nth(index)).toHaveAttribute('href', target);
    }
    if (file === 'index.html') {
      await testInfo.attach('products-menu-open', {
        body: await page.screenshot({ fullPage: true }), contentType: 'image/png',
      });
    }
    await menu.locator('summary').click();
    await expect(menu).not.toHaveAttribute('open', '');
    await expect(links.nth(0)).not.toBeVisible();
    await noHorizontalScroll(page);
  });
}

for (const [source, target] of [
  ['product.html', 'prism.html'],
  ['verify.html', 'prism.html#mcp'],
]) {
  test(source + ' redirects to ' + target, async ({ page }) => {
    const response = await page.goto('/' + source);
    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(new URL('/' + target, test.info().project.use.baseURL).href);
    await expect(page.locator('h1')).toBeVisible();
    if (target.endsWith('#mcp')) await expect(page.locator('#mcp')).toBeVisible();
    await noHorizontalScroll(page);
  });
}

test('product illustration renders with its caption and no screenshot request', async ({ page }, testInfo) => {
  const screenshotRequests = [];
  page.on('request', request => {
    if (/control-tower\.(jpg|jpeg|png|webp)/i.test(request.url())) screenshotRequests.push(request.url());
  });
  await open(page, 'index.html');
  const panel = page.locator('#product-view figure');
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('role', 'img');
  await expect(panel.locator('figcaption')).toContainText('Illustrative view of Control Tower.');
  await expect(panel.locator('img')).toHaveCount(0);
  expect(screenshotRequests).toEqual([]);
  await noHorizontalScroll(page);
  await testInfo.attach('illustrative-panel', {
    body: await panel.screenshot(), contentType: 'image/png',
  });
});

test('one cent toggles MATCH -> NOT EQUIVALENT -> MATCH', async ({ page }) => {
  await open(page, 'index.html');
  const button = page.locator('#cent-btn');
  const verdict = page.locator('#cent-chip');
  const amount = page.locator('#cent-new');
  await expect(verdict).toHaveText('MATCH');
  await expect(amount).toHaveText('18.27');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(verdict).toHaveText('NOT EQUIVALENT');
  await expect(amount).toHaveText('18.28');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toHaveText('Undo the difference');
  await noHorizontalScroll(page);
  await button.click();
  await expect(verdict).toHaveText('MATCH');
  await expect(amount).toHaveText('18.27');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toHaveText('Introduce a 1¢ difference');
  await noHorizontalScroll(page);
});

for (const [file, playerId, controlId, suffix = ''] of [
  ['factory.html', 'loopPlayer', 'loopPause'],
  ['proof.html', 'fxPlayer', 'fxPause'],
  ['prism.html', 'vfPlayer', 'vfPause'],
  ['index.html', 'prismPlayer', 'prismPause', ' animation'],
  ['index.html', 'apPlayer', 'apPause', ' animation'],
]) {
  test(file + ' ' + playerId + ' animation advances, freezes on pause, and resumes', async ({ page }) => {
    await open(page, file);
    const player = page.locator('#' + playerId);
    const control = page.locator('#' + controlId);
    await player.scrollIntoViewIfNeeded();
    const snapshot = () => player.evaluate(element =>
      element.getAnimations({ subtree: true }).map(animation => ({
        time: animation.currentTime,
        state: animation.playState,
      })));
    const initial = await snapshot();
    expect(initial.length, 'The animation must exist, not just a button').toBeGreaterThan(0);
    await expect.poll(async () => {
      const current = await snapshot();
      return current.length === initial.length &&
        current.every((item, i) => item.state === 'running' && item.time > initial[i].time);
    }).toBe(true);

    await control.click();
    await expect(control).toHaveText('Play' + suffix);
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await snapshot()).every(item => item.state === 'paused')).toBe(true);
    const paused = await snapshot();
    // A real interval is necessary to prove timelines stop, rather than
    // merely asserting a label or CSS class changed.
    await page.waitForTimeout(300);
    const frozen = await snapshot();
    expect(frozen.length).toBe(initial.length);
    frozen.forEach((item, i) => {
      expect(item.state).toBe('paused');
      expect(item.time).toBe(paused[i].time);
    });

    await control.click();
    await expect(control).toHaveText('Pause' + suffix);
    await expect(control).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => {
      const current = await snapshot();
      return current.length === frozen.length &&
        current.every((item, i) => item.state === 'running' && item.time > frozen[i].time);
    }).toBe(true);
    if (file === 'proof.html') {
      await control.click();
      await page.locator('#fxReplay').click();
      await expect(control).toHaveText('Pause');
      await expect(control).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#fxOld')).toHaveText('Oracle');
      await expect.poll(async () => (await snapshot()).every(item => item.state === 'running')).toBe(true);
    }
    await noHorizontalScroll(page);
  });
}

const drillFootnote = 'Synthetic workload with simulated money on public CI runners, PostgreSQL 17. Not yet covered: power or disk loss, separate physical machines, real provider billing, bank-scale volume.';

test('homepage presents the four products and the two recovery outcomes', async ({ page }) => {
  await open(page, 'index.html');
  // IBM Plex is the site's first-choice face at both review widths.
  await expect(page.locator('#crash-results')).toHaveCSS('font-family', /IBM Plex Sans/);
  await expect(page.locator('#crash-results .ly-stats')).toHaveCSS('display', 'grid');
  const products = page.locator('#products');
  await expect(products.getByRole('heading')).toHaveText('Build it, define it, judge it, let anyone check it.');
  const cards = products.getByRole('link');
  await expect(cards).toHaveCount(4);
  expect(await cards.evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual([
    'factory.html', 'spectrum.html', 'prism.html', 'aperture.html',
  ]);
  await expect(cards.nth(0)).toContainText('AI agents convert the code. Graph-on gives them exact, source-linked context; Orchestrator runs the work at scale, with exact books.');
  await expect(cards.nth(1).locator('small')).toHaveText('New');
  await expect(cards.nth(1)).toContainText('The contract for each program: every behavior the new code must keep, tied to the source lines and the recorded run that prove it.');
  await expect(cards.nth(2)).toContainText('The independent judge. Compares the old system and the new one field by field and signs one of three verdicts.');
  await expect(cards.nth(3)).toContainText('The open verifier. Anyone can re-check our evidence offline, without trusting us.');
  const results = page.locator('#factory-strip + #crash-results');
  await expect(results.getByRole('heading')).toHaveText('Crashed on purpose. Never charged twice.');
  await expect(results.locator('li')).toHaveText(['1,000 / 1,000 jobs completed in the normal run', '0 duplicate charges', '≈2 s standby takeover', '6 drills in public CI']);
  await expect(results).toContainText('999 jobs finished and one was held for review');
  await expect(results.locator('.ly-note')).toHaveText(drillFootnote);
  await results.getByRole('link').click();
  await expect(page).toHaveURL(/proof\.html#orchestrator-crash-failover$/);
});

test('Spectrum connects the example, evidence states and review conditions', async ({ page }) => {
  await open(page, 'spectrum.html');
  await expect(page.locator('h1')).toHaveText('Every behavior the new code must keep, with its proof.');
  await expect(page.locator('#contract-row dt')).toHaveText(['Claim', 'Source lines', 'Map anchor', 'Recorded run', 'Fingerprint']);
  await expect(page.locator('#contract-row blockquote')).toHaveText('The interest run takes one balance from $1,500.00 to $1,526.52 and leaves the other unchanged.');
  const states = page.locator('#claim-states');
  await expect(states.locator('h3')).toHaveText(['Open', 'Observed only', 'Confirmed']);
  await expect(states).toContainText('Only this state counts');
  await expect(page.locator('#claim-changes')).toContainText('A change re-opens the claim.');
  const catalog = page.locator('#first-catalog');
  await expect(catalog.getByRole('img', { name: '22 behaviors: 18 confirmed, 2 observed only, 2 open' })).toBeVisible();
  await expect(catalog.locator('.lycat > i')).toHaveCount(22);
  for (const [state, count] of [['cf', 18], ['ob', 2], ['op', 2]]) {
    await expect(catalog.locator('.lycat > .' + state)).toHaveCount(count);
  }
  await expect(catalog.locator('.lycat-key li')).toHaveText(['18 confirmed', '2 observed only', '2 open']);
  await expect(catalog).toContainText('Confirmed for the cited public test inputs, not every possible input.');
  await expect(page.locator('#where-it-fits h3')).toHaveText(['Graph-on', 'Spectrum', 'Prism', 'Aperture']);
  await expect(page.locator('#where-it-fits .v')).toHaveText(['informs', 'defines', 'enforces', 'replays']);
  const targets = await page.locator('#where-it-fits a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  expect(targets).toEqual(['factory.html#graph-on', 'prism.html', 'aperture.html']);
  await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', 'spectrum.html');
});


test('Spectrum lets readers pause and resume the evidence illustration', async ({ page }) => {
  await open(page, 'spectrum.html');
  const player = page.locator('.lysp');
  await expect(player).toBeVisible();
  await expect(page.locator('.lysp-caption')).toContainText('the source excerpt is simplified');
  const button = player.getByRole('button', { name: 'Pause animation' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  const badge = player.locator('.s-conf');
  await expect(badge).toHaveCSS('animation-name', 'lysp-conf');
  await button.click();
  const play = player.getByRole('button', { name: 'Play animation' });
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(badge).toHaveCSS('animation-play-state', 'paused');
  await play.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(badge).toHaveCSS('animation-play-state', 'running');
});

test('Spectrum shows a static Confirmed row when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'spectrum.html');
  const player = page.locator('.lysp');
  await expect(player.locator('.s-conf')).toHaveCSS('opacity', '1');
  await expect(player.locator('.s-open')).toHaveCSS('opacity', '0');
  await expect(player.locator('.s-obs')).toHaveCSS('opacity', '0');
  await expect(player.getByRole('button', { includeHidden: true })).toBeHidden();
  expect(await player.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await noHorizontalScroll(page);
});

test('Factory explains the graph comparison and the settlement policy', async ({ page }) => {
  await open(page, 'factory.html');
  const graph = page.locator('#graph-on');
  await expect(graph.locator('h2')).toHaveText('Graph-on: context the agents can trust');
  for (const detail of ['one topic at a time from a frozen map', 'source file and line', 'builder gets no map', 'benefit has yet to be measured']) {
    await expect(graph).toContainText(detail);
  }
  const work = page.locator('#orchestrator');
  await expect(work.locator('h2')).toHaveText('Orchestrator: agent work at scale, with exact books');
  for (const detail of ['reserves its budget', 'settles exactly once', 'never resends blindly']) {
    await expect(work).toContainText(detail);
  }
  await work.getByRole('link').click();
  await expect(page.locator(':target h2')).toHaveText('Orchestrator crash and failover');
});

test('proof gives all six drills, their scope and the diligence contact', async ({ page }) => {
  await open(page, 'proof.html');
  const card = page.locator('#orchestrator-crash-failover');
  await expect(card.locator('li strong')).toHaveText(['Worker kills.', 'PostgreSQL books.', 'PostgreSQL provider.', 'Database-server crash.', 'Unsafe takeovers refused.', 'Standby takeover.']);
  await expect(card.locator('li').nth(3)).toContainText('≈1 s in the native drill');
  await expect(card.locator('li').nth(5)).toContainText('≈2 s in CI');
  await expect(card.locator('.ly-note')).toHaveText(drillFootnote);
  await expect(card.getByRole('link')).toHaveCount(1);
  await expect(card.getByRole('link', { name: 'Evidence available for technical diligence' })).toHaveAttribute('href', /^mailto:/);
});

test('retired pages are absent from the static deployment and site links', async ({ request }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const retired = ['index-9.html', 'loop-in-10-seconds.html', 'dark-factory-at-work.html', 'verify-animation.html', 'verify-how-it-works.html'];
  const excluded = ['card' + 'demo', 'int' + 'calc', 'post' + 'tran'].join('|');
  const publicFiles = fs.readdirSync(root).filter(name => name.endsWith('.html'));
  for (const name of retired) {
    expect(fs.existsSync(path.join(root, name))).toBe(false);
    expect((await request.get('/' + name)).status()).toBe(404);
  }
  for (const name of publicFiles) {
    const html = fs.readFileSync(path.join(root, name), 'utf8');
    expect(html).not.toMatch(new RegExp(excluded, 'i'));
    for (const obsolete of retired) expect(html).not.toContain(obsolete);
  }
});
