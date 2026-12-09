/* End-to-end check of the ADMIN dashboard, in a real Chrome, against the mock
   Supabase + Cloudinary (tests/mock-backend.mjs) and the REAL serverless
   functions in api/ (run through server.js with environment variables pointing
   at the mock). The admin page is served with the real Content-Security-Policy
   from vercel.json, so a blocked script, image or request would show up here.

     node tests/e2e-admin.mjs

   Covers: sign-in rules, creating a project, multi-file upload with progress,
   validation (type / size / empty), chunked upload of a big video, retry after
   a failed upload, reordering, cover, layout, alt text, publishing, what the
   public sees, deleting a file / a project (and the files on Cloudinary),
   sign-out, and that nothing typed into a title can run as code. */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startMock } from './mock-backend.mjs';
import { launch, check, failures, sleep } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const PORT = 5188;
const SITE = 'http://localhost:' + PORT;
const OUT = process.env.SHOTS || '.';

process.env.CLOUDINARY_API_SECRET = 'test-secret';
const mock = await startMock();
const { db } = mock;
mock.addUser('admin@example.com', 'correct horse', true);
mock.addUser('visitor@example.com', 'visitor-pass', false);

const server = spawn('node', ['server.js'], {
  cwd: root, stdio: 'ignore',
  env: {
    ...process.env, PORT: String(PORT), SUPABASE_URL: mock.url, SUPABASE_ANON_KEY: 'anon-key',
    CLOUDINARY_CLOUD_NAME: 'democloud', CLOUDINARY_API_KEY: 'key123', CLOUDINARY_API_SECRET: 'test-secret',
    CLOUDINARY_API_BASE: mock.url,
    DEV_CSP_CONNECT: mock.url,        // lets the fake backend through the real policy; nothing else is relaxed
  },
});
// If the run throws part-way, the server would otherwise outlive it and keep
// port 5188 — and the next run would silently talk to that stale server, whose
// security policy still names the previous run's mock backend, so every
// sign-in fails with "Failed to fetch".
process.on('exit', () => { try { server.kill(); } catch (e) { /* already gone */ } });
let portTaken = false;
server.on('exit', (code) => { if (code) portTaken = true; });
for (let i = 0; i < 40; i++) { try { if ((await fetch(SITE + '/admin.html')).ok) break; } catch (e) { /* starting */ } await sleep(250); }
await sleep(300);
if (portTaken || server.exitCode !== null) {
  console.error(`Port ${PORT} is already in use (a leftover server from an earlier run?). Stop it and run again.`);
  process.exit(1);
}

// ---- files to upload -------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-'));
const MB = 1024 * 1024;
const f = (name, bytes) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof bytes === 'number' ? Buffer.alloc(bytes, 1) : bytes); return p; };
const photo = fs.readFileSync(path.join(root, 'assets', 'hero-plate.jpg'));
const files = {
  a: f('photo-a.jpg', photo), b: f('photo-b.png', photo), c: f('photo-c.jpg', photo),
  clip: f('clip.mp4', 6 * MB), huge: f('huge-film.mp4', 45 * MB),
  exe: f('virus.exe', 1000), big: f('toobig.jpg', 11 * MB), empty: f('empty.jpg', 0), flaky: f('flaky.jpg', photo),
  cover: f('z cover.jpg', photo),
};

const page = await launch({ width: 1280, height: 900 });
await page.intercept({
  replace: [{ part: 'assets/config.js', body: `window.OPULA_CONFIG = { supabaseUrl: '${mock.url}', supabaseAnonKey: 'anon-key', cloudName: 'democloud', showDemoContent: true, maxImageMB: 10, maxVideoMB: 100 };` }],
});

/* ---- small helpers --------------------------------------------------------- */
const q = JSON.stringify;
const click = (sel, text) => page.eval(`(() => { const els = [...document.querySelectorAll(${q(sel)})].filter(e => ${q(text || '')} === '' || e.textContent.trim() === ${q(text || '')}); if (!els.length) throw new Error('nothing to click: ' + ${q(sel + ' ' + (text || ''))}); els[0].click(); return els.length; })()`);
const setv = (sel, v) => page.eval(`(() => { const e = document.querySelector(${q(sel)}); if (!e) throw new Error('missing ' + ${q(sel)}); e.value = ${q(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
const text = (sel) => page.eval(`(() => { const e = document.querySelector(${q(sel)}); return e ? e.textContent : null; })()`);
const exists = (sel) => page.eval(`!!document.querySelector(${q(sel)})`);
async function waitFor(fn, ms = 8000, label = '') {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(120); }
  throw new Error('timed out waiting for ' + label);
}
const pickOption = (sel, label) => page.eval(`(() => { const s = document.querySelector(${q(sel)}); const o = [...s.options].find(o => o.textContent.trim() === ${q(label)}); if (!o) throw new Error('no option ' + ${q(label)}); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
const confirmModal = () => click('.modal .btn:not(.btn-quiet)');
const projectsInDb = () => db.projects;

const adminHead = await fetch(SITE + '/admin.html');
check('the admin page is served with a Content-Security-Policy, no-store and noindex', /default-src 'self'/.test(adminHead.headers.get('content-security-policy') || '') && /no-store/.test(adminHead.headers.get('cache-control') || '') && /noindex/.test(adminHead.headers.get('x-robots-tag') || ''), [...adminHead.headers]);
const homeHead = await fetch(SITE + '/');
check('the public site is NOT given that policy (it would break the pinned hero)', !homeHead.headers.get('content-security-policy') && homeHead.headers.get('x-content-type-options') === 'nosniff');

/* ================================================================ sign-in === */
await page.goto(SITE + '/admin.html', 1000);
await waitFor(() => exists('#em'), 10000, 'the sign-in form').catch(() => { /* reported just below */ });
check('the admin page shows a sign-in form, nothing else', await exists('#em') && await exists('#pw') && !(await exists('.plist')));

await setv('#em', 'admin@example.com'); await setv('#pw', 'wrong password');
await click('button[type=submit]');
await waitFor(async () => /not right/.test(await text('.login .err') || ''), 5000, 'wrong-password message');
check('a wrong password is refused with a plain message', true);
check('…and nothing else is revealed', !(await exists('.plist')));

/* The database cannot be reached (a paused Supabase project): say that, not
   "wrong password", and keep what was typed. */
mock.authDown = true;
await setv('#em', 'admin@example.com'); await setv('#pw', 'correct horse');
await click('button[type=submit]');
await waitFor(async () => /Cannot reach the website/.test(await text('.login .err') || ''), 9000, 'database-down message');
check('when the database cannot be reached, it says so (not "wrong password")', !/not right/.test(await text('.login .err')));
check('…and keeps the typed password', await page.eval(`document.getElementById('pw').value`) === 'correct horse');
mock.authDown = false;

/* Forgot the password: an emailed link to choose a new one. */
await click('#forgot');
await waitFor(() => exists('#fem'), 3000, 'forgot form');
check('"Forgot your password?" opens a form with the email already filled in', await page.eval(`document.getElementById('fem').value`) === 'admin@example.com');
await click('button[type=submit]');
await waitFor(async () => /^Sent\./.test(await text('.login .err') || ''), 5000, 'link sent');
check('…it asks Supabase to email a link that comes back to this page', mock.recoveries.length === 1 && mock.recoveries[0].email === 'admin@example.com' && /\/admin\.html$/.test(mock.recoveries[0].redirectTo || ''), mock.recoveries);
await setv('#fem', 'nobody@example.com'); await click('button[type=submit]');
await waitFor(async () => /nobody@example\.com is an admin account/.test(await text('.login .err') || ''), 5000, 'same reply');
check('…and gives the same reply for an email that is not an admin (nothing to learn from it)', true);
await click('button', 'Back to sign in');
await waitFor(() => exists('#pw'), 3000, 'back to sign-in');

await page.goto('about:blank', 200);   // the link arrives from Supabase's site: a fresh page load, not a jump within this one
await page.goto(SITE + '/admin.html' + mock.recoveryHash('admin@example.com'), 2000);
await waitFor(() => exists('#np1'), 6000, 'new-password form');
check('the emailed link opens "Choose a new password"', /Choose a new password/.test(await text('.login h1')));
check('…and the sign-in in the link is wiped from the address bar', await page.eval(`location.hash`) === '');
await setv('#np1', 'short'); await setv('#np2', 'short'); await click('button[type=submit]');
check('a too-short new password is refused', /at least 8/.test(await text('.login .err')));
await setv('#np1', 'a brand new phrase'); await setv('#np2', 'a different phrase'); await click('button[type=submit]');
check('two different passwords are refused', /not the same/.test(await text('.login .err')));
await setv('#np2', 'a brand new phrase'); await click('button[type=submit]');
await waitFor(() => exists('.tabs'), 6000, 'dashboard after choosing a new password');
check('saving the new password changes it and goes straight into the dashboard', mock.passwordOf('admin@example.com') === 'a brand new phrase');
await click('#signout');
await waitFor(() => exists('#em'), 4000, 'signed out');
await page.goto('about:blank', 200);
await page.goto(SITE + '/admin.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', 2000);
await waitFor(() => exists('#em'), 6000, 'sign-in after an expired link');
check('an expired link says so plainly', /expired or was already used/.test(await text('.login .err')));
mock.users.get('admin@example.com').password = 'correct horse';   // back to the password the rest of this file uses

await setv('#em', 'visitor@example.com'); await setv('#pw', 'visitor-pass');
await click('button[type=submit]');
await waitFor(async () => /not set up as an admin/.test(await text('.login .err') || ''), 6000, 'non-admin message');
check('a signed-in non-admin is turned away and signed out', await page.eval(`!document.querySelector('.plist') && document.getElementById('signout').hidden === true`));

await setv('#em', 'admin@example.com'); await setv('#pw', 'correct horse');
await click('button[type=submit]');
await waitFor(() => exists('.tabs'), 6000, 'dashboard');
check('the admin gets the dashboard', await text('#who') === 'admin@example.com');
check('empty state is friendly', /No projects yet/.test(await text('.plist')));

/* ============================================================ new project === */
await click('button', '+ New project');
await waitFor(() => exists('#f-title'), 4000, 'editor');
await setv('#f-title', 'Aanya & Dev');
check('the web address follows the title', await page.eval(`document.getElementById('f-slug').value`) === 'aanya-and-dev');
await pickOption('#f-cat', 'Mandap & Stage');
await page.eval(`(() => { const s = document.getElementById('f-story'); s.checked = true; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await setv('#f-loc', 'Udaipur'); await setv('#f-occ', 'Wedding'); await setv('#f-desc', 'A palace courtyard.');
check('before saving, uploads are not offered yet', /Create the project first/.test(await text('#media-card')));
await click('button', 'Create project');
await waitFor(() => exists('.drop'), 5000, 'upload area after create');
check('the project is saved as a DRAFT', projectsInDb().length === 1 && projectsInDb()[0].status === 'draft' && projectsInDb()[0].slug === 'aanya-and-dev');
check('category, story flag and location were saved', projectsInDb()[0].is_story === true && projectsInDb()[0].location === 'Udaipur' && !!projectsInDb()[0].category_id);
const project = projectsInDb()[0];

/* ============================================================== uploading === */
await page.setFiles('input[type=file]', [files.exe, files.big, files.empty]);
await waitFor(async () => (await page.eval(`document.querySelectorAll('.qitem').length`)) === 3, 4000, 'three rejected rows');
const rejects = await page.eval(`[...document.querySelectorAll('.qitem .qstate')].map(e => e.textContent)`);
check('a .exe is refused before any upload', rejects.some((t) => /Not a supported file type/.test(t)), rejects);
check('an oversize photo is refused with its size and the limit', rejects.some((t) => /Too large: 11\.0 MB \(limit 10 MB/.test(t)), rejects);
check('an empty file is refused', rejects.some((t) => /empty/.test(t)), rejects);
check('nothing was sent to Cloudinary for those', mock.uploads.length === 0);
await page.eval(`[...document.querySelectorAll('.qitem .btn')].filter(b => b.textContent === 'Remove').forEach(b => b.click())`);

await page.setFiles('input[type=file]', [files.a, files.b, files.clip, files.huge]);
await waitFor(async () => (await page.eval(`document.querySelectorAll('.mcard').length`)) === 4, 25000, 'four uploaded files');
check('four files uploaded and appear in the project', db.media.filter((m) => m.project_id === project.id).length === 4);
check('uploads went into the project\'s own folder', mock.uploads.every((u) => u.folder === 'opula/aanya-and-dev'), mock.uploads);
check('the 45 MB video went up in 20 MB pieces (3 requests)', mock.chunkRequests === 3, mock.chunkRequests);
const rows = db.media.filter((m) => m.project_id === project.id).sort((a, b) => a.sort_order - b.sort_order);
check('sort numbers are distinct (parallel uploads did not collide)', new Set(rows.map((r) => r.sort_order)).size === 4, rows.map((r) => r.sort_order));
check('video rows carry duration and a poster address', rows.filter((r) => r.type === 'video').every((r) => r.duration > 0 && /\/video\/upload\/.*\.jpg$/.test(r.thumb_url)), rows.map((r) => [r.type, r.duration, r.thumb_url]));
check('photo rows carry size, an optimised thumbnail address and a layout', rows.filter((r) => r.type === 'image').every((r) => r.width && r.height && /f_auto,q_auto/.test(r.thumb_url) && ['wide', 'tall'].includes(r.layout)));
check('the first upload became the cover automatically', !!db.projects[0].cover_media_id);
check('the file list shows the cover badge once', await page.eval(`document.querySelectorAll('.mcard.cover').length`) === 1);
await page.shot(OUT + '/e2e-admin-media.jpg', fs);

/* ============================================================== management === */
const ids = rows.map((r) => r.id);
// move the 2nd file earlier
await page.eval(`document.querySelectorAll('.mcard')[1].querySelector('[aria-label="Move earlier"]').click()`);
await waitFor(() => { const o = db.media.filter((m) => m.project_id === project.id).sort((a, b) => a.sort_order - b.sort_order).map((m) => m.id); return o[0] === ids[1] && o[1] === ids[0]; }, 4000, 'reorder');
check('moving a file earlier swaps the order in the database', true);

// make the 3rd file the cover
await page.eval(`document.querySelectorAll('.mcard')[2].querySelector('[aria-label="Use as cover"]').click()`);
await waitFor(() => db.projects[0].cover_media_id === db.media.filter((m) => m.project_id === project.id).sort((a, b) => a.sort_order - b.sort_order)[2].id, 4000, 'cover change');
check('choosing a cover saves it', true);

// layout + alt text on the first photo's card (files keep their names' order, so the videos come first)
await page.eval(`(() => { const c = [...document.querySelectorAll('.mcard')].find((x) => x.querySelector('select')); const s = c.querySelector('select'); s.value = 'half'; s.dispatchEvent(new Event('change', { bubbles: true })); const i = c.querySelector('input[type=text]'); i.value = 'The mandap at dusk'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await waitFor(() => db.media.some((m) => m.layout === 'half' && m.alt === 'The mandap at dusk'), 4000, 'layout + alt');
check('layout and a description are saved', true);

// a simulated Cloudinary failure, then retry
mock.failNextUpload = 1;
await page.setFiles('input[type=file]', [files.flaky]);
await waitFor(async () => /Invalid image file/.test(await text('.qitem .qstate') || ''), 8000, 'upload error message');
check('a failed upload is reported on its row, with Cloudinary\'s reason', true);
check('…and no half-saved row was left behind', db.media.filter((m) => m.project_id === project.id).length === 4);
await click('.qitem .btn', 'Retry');
await waitFor(async () => (await page.eval(`document.querySelectorAll('.mcard').length`)) === 5, 10000, 'retry success');
check('Retry works once the problem is gone', db.media.filter((m) => m.project_id === project.id).length === 5);

/* ================================================================ publish === */
await pickOption('#f-status', 'Published (live on the website)');
await click('button', 'Save changes');
await waitFor(() => db.projects[0].status === 'published', 5000, 'publish');
const pub = await (await fetch(`${mock.url}/rest/v1/projects?select=slug&status=eq.published`, { headers: { apikey: 'anon-key', Authorization: 'Bearer anon-key' } })).json();
check('once published, an anonymous visitor can see it', pub.some((p) => p.slug === 'aanya-and-dev'), pub);
const media = await (await fetch(`${mock.url}/rest/v1/media?select=public_id`, { headers: { apikey: 'anon-key', Authorization: 'Bearer anon-key' } })).json();
check('…and its files', media.length === 5, media.length);

// publish without any file is blocked
await click('button', '← All projects');
await waitFor(() => exists('.plist'), 4000, 'list');
await click('button', '+ New project');
await waitFor(() => exists('#f-title'), 3000);
await setv('#f-title', '<img src=x onerror=window.__x=1>');
await pickOption('#f-status', 'Published (live on the website)');
await click('button', 'Create project');
await sleep(600);
check('publishing an empty project is blocked with a clear message', /Add at least one photo or video/.test(await text('#toasts') || '') && db.projects.length === 1);
await pickOption('#f-status', 'Draft (hidden)');
await click('button', 'Create project');
await waitFor(() => db.projects.length === 2, 4000, 'second project');
check('a title with markup is stored as text', db.projects[1].title === '<img src=x onerror=window.__x=1>');
await click('button', '← All projects');
await waitFor(() => exists('.plist'), 4000);
check('…shown as text in the list, never run as code', await page.eval(`window.__x === undefined && document.querySelector('.ptitle').textContent.includes('<img')`));

await page.shot(OUT + '/e2e-admin-list.jpg', fs);

/* ================================================================== delete === */
await click('.prow .btn', 'Edit');           // first row = newest = the markup one
await waitFor(() => exists('#f-title'), 3000);
await click('button', '← All projects');
await waitFor(() => exists('.plist'), 4000);
const rowFor = (title) => `[...document.querySelectorAll('.prow')].find(r => r.querySelector('.ptitle').textContent.includes(${q(title)}))`;
await page.eval(`${rowFor('Aanya')}.querySelector('.btn-danger').click()`);
await waitFor(() => exists('.modal'), 3000);
check('deleting asks first, in plain words', /permanently removes/.test(await text('.modal') || ''));
await page.eval(`document.querySelector('.modal .btn-quiet').click()`);      // Cancel
await sleep(300);
check('cancelling deletes nothing', db.projects.length === 2 && mock.deleted.length === 0);

await page.eval(`${rowFor('Aanya')}.querySelector('.btn-danger').click()`);
await waitFor(() => exists('.modal'), 3000);
await confirmModal();
await waitFor(() => db.projects.length === 1, 8000, 'project deletion');
check('deleting a project removes its row and its media rows', db.media.filter((m) => m.project_id === project.id).length === 0);
check('…and all 5 files from Cloudinary', mock.deleted.length === 5 && mock.deleted.every((d) => d.includes('opula/aanya-and-dev/')), mock.deleted);

/* ============================================ file removal + storage failure === */
mock.deleted.length = 0;
const p2 = db.projects[0];
await click('.prow .btn', 'Edit');
await waitFor(() => exists('.drop'), 4000);
await page.setFiles('input[type=file]', [files.a, files.b, files.c]);
await waitFor(async () => (await page.eval(`document.querySelectorAll('.mcard').length`)) === 3, 15000, 'three files in project 2');
// The row goes first, then the file: a failed delete never leaves a broken
// picture on the live site; a file Cloudinary keeps is only reported.
mock.failDelete = true;
await page.eval(`document.querySelectorAll('.mcard')[0].querySelector('[aria-label="Delete this file"]').click()`);
await waitFor(() => exists('.modal'), 3000); await confirmModal();
await waitFor(() => db.media.filter((m) => m.project_id === p2.id).length === 2, 6000, 'row removed though storage failed');
await waitFor(async () => /could not be removed from storage/i.test(await text('#toasts') || ''), 4000, 'storage-failure warning');
check('if Cloudinary will not delete, the photo still leaves the website and a warning says the file stayed in storage',
  /could not be removed from storage/i.test(await text('#toasts') || ''));
check('the cover moves to a remaining file when the cover is deleted', db.projects[0].cover_media_id === db.media.find((m) => m.project_id === p2.id).id);
mock.failDelete = false;
mock.deleted.length = 0;
await page.eval(`document.querySelectorAll('.mcard')[0].querySelector('[aria-label="Delete this file"]').click()`);
await waitFor(() => exists('.modal'), 3000); await confirmModal();
await waitFor(() => db.media.filter((m) => m.project_id === p2.id).length === 1, 6000, 'single delete');
await waitFor(() => mock.deleted.length >= 1, 4000, 'file removed from Cloudinary');
check('deleting one file removes it from Cloudinary and the database', mock.deleted.length >= 1);
check('the cover moves to the remaining file again', db.projects[0].cover_media_id === db.media.find((m) => m.project_id === p2.id).id);

/* ============================================================== categories === */
await click('button', '← All projects');
await waitFor(() => exists('.tabs'), 4000);
await click('.tab', 'Categories');
await waitFor(() => exists('.crow'), 3000);
await setv('.crow:last-child input', 'Haldi & Mehndi');
await click('.crow:last-child .btn', 'Add category');
await waitFor(() => db.categories.some((c) => c.slug === 'haldi-and-mehndi'), 4000, 'new category');
check('a category can be added', true);

/* ================================================================ home film === */
await click('.tab', 'Home film');
await waitFor(async () => /Now showing: the built-in/.test(await text('.film-now') || ''), 6000, 'home film tab');
check('Home film: shows the built-in film until one is uploaded; the phone slot waits for a computer film',
  await page.eval(`(() => { const b = document.querySelector('.film-slot.is-tall .btn-gold'); return !!b && b.disabled; })()`));
const filmProj = () => db.projects.find((p) => p.slug === 'home-film');
const filmMedia = () => (filmProj() ? db.media.filter((m) => m.project_id === filmProj().id) : []);
await page.setFiles('input[aria-label="Choose the computer film"]', [files.clip]);
await waitFor(async () => /Now showing: your film/.test(await text('.film-now') || ''), 20000, 'film uploaded');
check('…a computer film is saved as the published home film, in its own folder', !!filmProj() && filmProj().status === 'published'
  && filmMedia().length === 1 && filmMedia()[0].layout === 'wide' && mock.uploads.some((u) => u.folder === 'opula/home-film'), [filmProj(), filmMedia()]);
await page.setFiles('input[aria-label="Choose the phone film"]', [files.clip]);
await waitFor(() => filmMedia().length === 2, 20000, 'phone film');
check('…a phone film is saved beside it', filmMedia().some((m) => m.layout === 'tall'), filmMedia());
const oldWide = filmMedia().find((m) => m.layout === 'wide');
await page.setFiles('input[aria-label="Choose the computer film"]', [files.clip]);
await waitFor(() => filmMedia().length === 2 && !filmMedia().some((m) => m.id === oldWide.id), 20000, 'computer film replaced');
check('…replacing the computer film removes the old one, from the database and from Cloudinary', mock.deleted.some((d) => d.includes(oldWide.public_id)), mock.deleted);
await waitFor(() => exists('#fl-name'), 4000, 'words form');
await setv('#fl-name', 'A Haldi'); await setv('#fl-cap', 'A haldi, start to finish');
await click('button', 'Save words');
await waitFor(() => filmProj().occasion === 'A Haldi', 5000, 'words saved');
check('…the words beside the film are saved', filmProj().description === 'A haldi, start to finish', filmProj());
await click('.tab', 'Projects');
await waitFor(() => exists('.plist'), 4000, 'projects list');
check('…and the home film is not listed under Projects', !/Home page film/.test(await text('.plist')));

// The home page plays it: the file as uploaded, its own sound, its words, no zoom.
await page.goto(SITE + '/', 2500);
const wideRow = filmMedia().find((m) => m.layout === 'wide');
await waitFor(async () => (await page.eval(`document.querySelector('.film-video').dataset.wide`)) === wideRow.url, 12000, 'home page film').catch(() => { /* reported below */ });
const onHome = await page.eval(`(() => { const v = document.querySelector('.film-video'); return { wide: v.dataset.wide, tall: v.dataset.tall, sound: v.dataset.wideSound,
  eyebrow: document.querySelector('.film-eyebrow').textContent.trim(), caption: document.querySelector('.film-caption span').textContent.trim(),
  stamped: document.querySelector('.ed-film').classList.contains('is-stamped') }; })()`);
check('the home page plays the uploaded film as uploaded, with its own sound and words', onHome.wide === wideRow.url && !!onHome.tall
  && /\.m4a$/.test(onHome.sound) && onHome.sound.includes(wideRow.public_id) && onHome.eyebrow === 'The Film · A Haldi'
  && onHome.caption === 'A haldi, start to finish' && onHome.stamped === false, onHome);

// Back to the built-in film.
await page.goto(SITE + '/admin.html', 1500);
await waitFor(() => exists('.tabs'), 8000, 'dashboard again');
await click('.tab', 'Home film');
await waitFor(() => exists('.film-reset button'), 6000, 'reset button');
const filmFiles = filmMedia().map((m) => m.public_id);
await click('.film-reset button');
await waitFor(() => exists('.modal'), 3000, 'confirm'); await confirmModal();
await waitFor(() => !filmProj(), 6000, 'film reset');
check('going back to the built-in film removes the films (database and Cloudinary) and the hidden project',
  !filmProj() && filmFiles.length === 2 && filmFiles.every((id) => mock.deleted.some((d) => d.includes(id))), mock.deleted);
await waitFor(async () => /Now showing: the built-in/.test(await text('.film-now') || ''), 4000, 'built-in again');
await click('.tab', 'Projects');
await waitFor(() => exists('.plist'), 4000, 'projects list');

/* ====================================================== real celebrations === */
await click('.tab', 'Real Celebrations');
await waitFor(() => exists('.story-slots'), 4000, 'Real Celebrations tab');
check('the Real Celebrations tab shows the home row: three sample places while there are none',
  await page.eval(`document.querySelectorAll('.story-slot.is-empty').length`) === 3 && /No celebrations yet/.test(await text('.plist')));
await click('button', '+ New celebration');
await waitFor(() => exists('#f-title'), 3000, 'celebration form');
check('a celebration has the shorter form: no category, order, story or featured boxes',
  await text('h1') === 'New celebration' && await page.eval(`!document.getElementById('f-cat') && !document.getElementById('f-order') && !document.getElementById('f-story') && !document.getElementById('f-feat') && !!document.getElementById('f-loc')`));
await setv('#f-title', 'Marigold Evening'); await setv('#f-loc', 'Padmavat Resort');
await click('button', 'Create celebration');
await waitFor(() => exists('.drop'), 5000, 'upload area for the celebration');
const cel = db.projects.find((p) => p.slug === 'marigold-evening');
check('it is saved as a celebration with no category (so it never takes a crafts card), as a draft',
  !!cel && cel.is_story === true && cel.category_id == null && cel.status === 'draft', cel);
await page.setFiles('input[type=file]', [files.cover, files.c, files.a]);
await waitFor(async () => (await page.eval(`document.querySelectorAll('.mcard').length`)) === 3, 15000, 'three celebration files');
const celRows = db.media.filter((m) => m.project_id === cel.id).sort((a, b) => a.sort_order - b.sort_order);
check('files keep the order of their names, whatever order they finish in', celRows.map((m) => m.public_id.split('/').pop()).join() === 'photo-a,photo-c,z_cover'
  || celRows.map((m) => m.public_id).every((id, i) => id.includes(['photo-a', 'photo-c', 'cover'][i])), celRows.map((m) => m.public_id));
check('a photo with "cover" in its name becomes the cover', db.projects.find((p) => p.id === cel.id).cover_media_id === celRows[2].id);
await pickOption('#f-status', 'Published (live on the website)');
await click('button', 'Save changes');
await waitFor(() => db.projects.find((p) => p.id === cel.id).status === 'published', 5000, 'celebration published');
check('publishing a celebration does not ask for a category', !(await exists('.modal')));
await click('button', '← Real Celebrations');
await waitFor(() => exists('.story-slots'), 4000, 'back to the tab');
check('…its card takes the first place in the row, with the home page caption',
  await page.eval(`document.querySelectorAll('.story-slot.is-empty').length`) === 2 && /Marigold Evening\s+\/\/\s+Padmavat Resort/.test(await text('.story-slot .story-cap')),
  await page.eval(`[...document.querySelectorAll('.story-slot')].map((s) => s.className + ': ' + s.textContent)`));
// A second one, then reorder.
await click('button', '+ New celebration');
await waitFor(() => exists('#f-title'), 3000);
await setv('#f-title', 'Aanya & Dev');
await click('button', 'Create celebration');
await waitFor(() => db.projects.some((p) => p.slug === 'aanya-and-dev'), 4000, 'second celebration');
await click('button', '← Real Celebrations');
await waitFor(async () => (await page.eval(`document.querySelectorAll('.prow').length`)) === 2, 4000, 'two celebrations listed');
check('the newest is listed first, as on the home page', /Aanya/.test(await text('.prow .ptitle')));
await page.eval(`document.querySelector('.prow [aria-label="Move down"]').click()`);
await waitFor(async () => /Marigold/.test(await text('.prow .ptitle') || ''), 4000, 'reordered');
const order = db.projects.filter((p) => p.is_story).sort((a, b) => a.sort_order - b.sort_order).map((p) => p.slug);
check('the arrows reorder them, saved in the database', order.join() === 'marigold-evening,aanya-and-dev', order);
await page.shot(OUT + '/e2e-admin-celebrations.jpg', fs);
// The home page shows it in the Real Celebrations row.
await page.goto(SITE + '/', 2500);
await waitFor(async () => /Marigold/i.test(await text('.ed-stories .ed-three') || ''), 10000, 'home row').catch(() => { /* reported below */ });
check('the home page shows the published celebration first in Real Celebrations', /Marigold/i.test(await page.eval(`document.querySelector('.ed-stories .ed-three > *').textContent`)));
await page.goto(SITE + '/admin.html', 1500);
await waitFor(() => exists('.tabs'), 8000, 'dashboard after the home page');

/* ================================================================= sign out === */
await click('#signout');
await waitFor(() => exists('#em'), 4000, 'back to sign-in');
check('signing out returns to the sign-in form and hides the dashboard', !(await exists('.tabs')));
await page.goto(SITE + '/admin.html', 3000);
check('after sign-out a reload still asks for sign-in', await exists('#em') && !(await exists('.tabs')));

/* ==================================================================== misc === */
check('the real Content-Security-Policy blocked nothing the dashboard needs', page.csp.length === 0, page.csp);
check('no JavaScript errors in the dashboard', page.logs.filter((l) => l.startsWith('EXCEPTION')).length === 0, page.logs);

await page.close(); server.kill(); await mock.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures() ? `\n${failures()} check(s) FAILED` : '\nAll checks passed');
process.exit(failures() ? 1 : 0);
