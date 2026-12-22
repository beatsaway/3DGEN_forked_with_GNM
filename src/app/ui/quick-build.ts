/**
 * Quick build: the sidebar's guided mode. A plain-words summary of the character, then a few steps
 * of options to tap (body, heritage, outfit, colours, hair and face, extras, action). Every tap
 * updates the character straight away; what can't be picked says why when tapped; Undo, Surprise
 * me and Start over are always at hand; and each step links to its full controls in Detailed.
 *
 * It reads everything back from the character's settings (quick-data.ts), so it always matches
 * the character, however it was made: here, in Detailed, from a ready-made character or a link.
 *
 * By keyboard, Tab moves between rows and the arrow keys move along a row; Enter or Space picks.
 * Screen readers hear the character's new description after each change, and why a tap did nothing.
 */
import { clipById } from '../../core/anim/clips';
import { DEFAULT_PARAMS, PRESETS, newFace, yearsToAge, type HumanParams, type OutfitPattern } from '../../core/params';
import type { Ctx } from './context';
import { $, el } from './dom';
import type { History } from './history';
import * as Q from './quick-data';
import {VEHICLE_CLIP,VEHICLE_FINISHES,VEHICLE_VARIANTS,VEHICLE_LIVERY_LABELS,bodyFor,liveriesFor,vehicleName,type VehicleBody,type VehicleId,type VehicleStyle} from '../../core/props/vehicles';

type Mode = 'quick' | 'detailed';
const MODE_KEY = '3dgen.mode';
const ROOT = import.meta.env.BASE_URL;

/** The steps, and the Detailed section each one's "Fine-tune" opens. */
const STEPS = [
  { id: 'body', title: 'Body', detailed: 'Body' },
  { id: 'heritage', title: 'Heritage', detailed: 'Ethnicity' },
  { id: 'outfit', title: 'Outfit', detailed: 'Clothing' },
  { id: 'colours', title: 'Colours', detailed: 'Clothing' },
  { id: 'hair', title: 'Hair & face', detailed: 'Hair' },
  { id: 'extras', title: 'Extras', detailed: 'Accessories' },
  { id: 'vehicle', title: 'Vehicle', detailed: 'Props' },
  { id: 'action', title: 'Action', detailed: '' },
] as const;
type StepId = (typeof STEPS)[number]['id'];
/** The rows of each step (a step is ticked once any of its rows was picked here). */
const ROWS: Record<StepId, string[]> = {
  body: ['gender', 'age', 'build', 'height'],
  heritage: ['heritage'],
  outfit: ['style'],
  colours: ['colours'],
  hair: ['hair', 'sides', 'hairline', 'hairColour', 'beard', 'eyes', 'expression'],
  extras: ['glasses', 'jewellery', 'earrings', 'hat', 'tattoos', 'bag', 'held'],
  vehicle: ['vehicle', 'vehicleColour', 'vehicleDesign', 'vehicleFinish', 'vehicleVariant'],
  action: ['action'],
};
const READY_SHOWN = 8;

/** Groups that Surprise me can randomise. The default deliberately includes a new face and extras. */
const SURPRISE_OPTIONS = [
  { id: 'body', rows: 'body', label: 'Body', hint: 'Age, build and height; gender can change when Outfit is also ticked', defaultOn: true },
  { id: 'heritage', rows: 'heritage', label: 'Heritage', hint: 'Heritage mix and skin tone', defaultOn: true },
  { id: 'outfit', rows: 'outfit', label: 'Outfit', hint: 'Clothing style and shoes', defaultOn: true },
  { id: 'colours', rows: 'colours', label: 'Colours', hint: 'Outfit colours and garment patterns', defaultOn: true },
  { id: 'hairFace', rows: 'hair', label: 'Hair & face', hint: 'A new face shape, brows, hair, beard, eyes and expression', defaultOn: true },
  { id: 'extras', rows: 'extras', label: 'Extras', hint: 'Glasses, hat, jewellery, earrings, tattoos, bag and held item; the preview may reset to Idle if the current action no longer fits', defaultOn: true },
  { id: 'vehicle', rows: 'vehicle', label: 'Vehicle', hint: 'A random vehicle and its style; also switches to its preview clip', defaultOn: false },
  { id: 'action', rows: 'action', label: 'Action', hint: 'A random animation to play', defaultOn: false },
] as const;
type SurpriseScope = (typeof SURPRISE_OPTIONS)[number]['id'];
const SURPRISE_KEY = '3dgen.surpriseScopes.v1';
const defaultSurpriseScopes = () => new Set<SurpriseScope>(SURPRISE_OPTIONS.filter((o) => o.defaultOn).map((o) => o.id));

export function quickBuild(ctx: Ctx, hist: History): void {
  const { store, cat } = ctx;
  const root = el('div', { id: 'quick' });
  $('#controls').before(root);
  /** Rows picked here: drives the step checkmarks and the gender/heritage helpers. */
  const chosen = new Set<string>();
  let surpriseScopes = loadSurpriseScopes();
  let clip = 'idle', allReady = false;
  const p = () => store.params;

  function loadSurpriseScopes(): Set<SurpriseScope> {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SURPRISE_KEY) ?? 'null');
      if (Array.isArray(saved)) {
        const valid = new Set<string>(SURPRISE_OPTIONS.map((o) => o.id));
        return new Set(saved.filter((id): id is SurpriseScope => typeof id === 'string' && valid.has(id)));
      }
    } catch { /* a bad preference must not stop Quick build */ }
    return defaultSurpriseScopes();
  }
  function saveSurpriseScopes() {
    try { localStorage.setItem(SURPRISE_KEY, JSON.stringify([...surpriseScopes])); } catch { /* optional preference */ }
  }

  // --- Mode switch -----------------------------------------------------------------------
  const tabs = new Map<Mode, HTMLButtonElement>();
  const switcher = el('div', { className: 'mode-switch', role: 'tablist', ariaLabel: 'Editing mode' });
  for (const [m, label, hint] of [['quick', 'Quick build', 'Tap to build'], ['detailed', 'Detailed', 'Every setting']] as const) {
    const b = el('button', { role: 'tab', title: hint }, el('b', { textContent: label }), el('span', { textContent: hint }));
    b.addEventListener('click', () => setMode(m));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const other = m === 'quick' ? 'detailed' : 'quick';
      setMode(other);
      tabs.get(other)!.focus();
    });
    tabs.set(m, b);
    switcher.append(b);
  }
  $('#panel header h1').after(switcher);
  function setMode(m: Mode, save = true) {
    document.body.dataset.mode = m;
    tabs.forEach((b, k) => {
      b.ariaSelected = String(k === m);
      b.tabIndex = k === m ? 0 : -1;
      b.classList.toggle('on', k === m);
    });
    if (save) {
      try {
        localStorage.setItem(MODE_KEY, m);
      } catch {
        /* storage unavailable */
      }
    }
    if (m === 'quick') render();
  }

  /** Open a Detailed section and bring it into view. */
  function fineTune(title: string) {
    setMode('detailed');
    const d = [...document.querySelectorAll<HTMLDetailsElement>('#controls > details')].find((x) => x.querySelector('summary')?.textContent === title);
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    d.classList.remove('flash');
    void d.offsetWidth;
    d.classList.add('flash');
  }

  // --- Changes -----------------------------------------------------------------------------
  // The toast is for eyes; screen readers hear the same words through `live`, with the character's new description.
  const toastEl = el('div', { className: 'qb-toast', ariaHidden: 'true' });
  const live = el('div', { className: 'sr-only', role: 'status', ariaLive: 'polite' });
  live.dataset.k = 'live';
  let toastTimer = 0, sayTimer = 0, note = '', changed = false;
  /** Read aloud by screen readers (cleared first, so the same words are read again). */
  function say(text: string) {
    live.textContent = '';
    clearTimeout(sayTimer);
    sayTimer = window.setTimeout(() => (live.textContent = text), 80);
  }
  function toast(text: string, kind: 'info' | 'why' = 'info') {
    // A reason is read straight away (nothing changed); a note is read with the description that follows.
    if (kind === 'why') say(text);
    else note = text;
    toastEl.textContent = text;
    toastEl.dataset.kind = kind;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), Math.max(3500, text.length * 55));
  }
  /** Apply a change picked in a row; other controls refresh to match. */
  function apply(row: string, patch: Q.Patch, notes: string[] = []) {
    chosen.add(row);
    store.set(patch);
    store.emit('sync');
    if (notes.length) toast(notes.join(' '));
  }
  function replace(next: HumanParams, note: string) {
    chosen.clear();
    store.replaceAll(next);
    toast(note);
  }

  // --- Building blocks ---------------------------------------------------------------------
  type Pick = Q.Option & { on: boolean };
  /**
   * A row of options (any number can be on). Blocked ones explain themselves when tapped.
   * `blockedNow` judges a tap on the character as it is at that moment (taps can come faster than
   * the panel redraws), for rows whose options depend on other choices.
   */
  function row(key: string, label: string, opts: Pick[], pick: (id: string) => void, kind: 'pills' | 'swatches' | 'thumbs' = 'pills', note?: string, blockedNow?: (id: string) => string | undefined) {
    const list = el('div', { className: `qb-opts qb-${kind}`, role: 'group', ariaLabel: label });
    for (const o of opts) {
      const b = el('button', { className: 'qb-opt', title: o.blocked ?? o.label, ariaPressed: String(o.on) });
      b.dataset.k = `${key}:${o.id}`;
      if (o.on) b.classList.add('on');
      if (o.blocked) {
        b.classList.add('blocked');
        b.ariaDisabled = 'true';
      }
      if (kind === 'swatches') {
        b.ariaLabel = o.label;
        if (o.swatch) b.style.setProperty('--sw', o.swatch);
        else b.classList.add('text');
        b.append(el('span', { className: 'qb-sw' }), o.swatch ? '' : el('span', { className: 'qb-sw-label', textContent: o.label }));
      } else {
        if (o.thumb) b.append(el('img', { src: ROOT + o.thumb, alt: '', loading: 'lazy' }));
        b.append(el('span', { textContent: o.label }));
      }
      b.addEventListener('click', () => {
        const why = blockedNow ? blockedNow(o.id) : o.blocked;
        if (why) toast(why, 'why');
        else pick(o.id);
      });
      list.append(b);
    }
    return el('div', { className: 'qb-row' }, el('div', { className: 'qb-label', textContent: label }), list, ...(note ? [el('div', { className: 'qb-note', textContent: note })] : []));
  }
  /**
   * A colour row: the palette, plus "Custom" for any colour. Custom opens the system colour picker;
   * its dot previews the colour while choosing and the character updates once it's picked.
   */
  function colourRow(key: string, label: string, palette: Q.Option[], current: string, pick: (hex: string) => void) {
    const cur = current.toLowerCase();
    const known = palette.some((c) => c.swatch?.toLowerCase() === cur);
    const r = row(key, label, palette.map((c) => ({ ...c, on: c.swatch?.toLowerCase() === cur })), (id) => pick(palette.find((c) => c.id === id)!.swatch!), 'swatches');
    const input = el('input', { type: 'color', className: 'qb-color-input', tabIndex: -1, value: /^#[0-9a-f]{6}$/i.test(current) ? current : '#888888' });
    const dot = el('span', { className: `qb-sw${known ? ' rainbow' : ''}` });
    if (!known) dot.style.setProperty('--sw', current);
    const btn = el('button', { className: `qb-opt qb-custom${known ? '' : ' on'}`, title: `${label}: any colour`, ariaPressed: String(!known) }, dot, el('span', { textContent: known ? 'Custom…' : 'Custom' }));
    btn.dataset.k = `${key}:${label}:custom`;
    btn.addEventListener('click', () => {
      try {
        input.showPicker();
      } catch {
        input.click();
      }
    });
    input.addEventListener('input', () => {
      dot.classList.remove('rainbow');
      dot.style.setProperty('--sw', input.value);
    });
    input.addEventListener('change', () => pick(input.value));
    // (The input sits under the button, so the picker opens there.)
    r.querySelector('.qb-opts')!.append(el('span', { className: 'qb-custom-wrap' }, btn, input));
    return r;
  }

  // --- The steps -----------------------------------------------------------------------------
  function bodyStep(q: HumanParams) {
    const g = Q.genderOf(q);
    return [
      row('gender', 'Gender', Q.GENDERS.map((o) => ({ ...o, on: o.id === g })), (id) => {
        if (id === Q.genderOf(p())) return;
        const { patch, notes } = Q.genderPatch(p(), id as Q.Gender, chosen);
        apply('gender', patch, notes);
      }),
      row('age', 'Age', Q.AGES.map((a) => ({ id: a.id, label: `${a.label} · ${a.years}`, on: a.id === Q.ageOf(q) })), (id) => {
        const a = Q.AGES.find((x) => x.id === id)!, now = p();
        const patch: Q.Patch = { age: yearsToAge(a.years) };
        const notes: string[] = [];
        // Adult-only things go when the character becomes a teen.
        if (a.years < 18) {
          if (now.tattoos.length) {
            patch.tattoos = [];
            notes.push('Tattoos are only for adult characters, so they were removed (Undo brings them back).');
          }
          const st = Q.styleById.get(Q.styleOf(now) ?? '');
          if (st?.adult) {
            Object.assign(patch, Q.applyStyle(now, Q.styleById.get('casual')!));
            notes.push(`${st.label} is only for adults, so the outfit is now Casual.`);
          }
        }
        apply('age', patch, notes);
      }),
      row('build', 'Build', Q.BUILDS.map((b) => ({ id: b.id, label: b.label, on: b.id === Q.buildOf(q) })), (id) => {
        const b = Q.BUILDS.find((x) => x.id === id)!;
        apply('build', { muscle: b.muscle, weight: b.weight });
      }),
      row('height', 'Height', Q.HEIGHTS.map((h) => ({ id: h.id, label: h.label, on: h.id === Q.heightOf(q) })), (id) => apply('height', { height: Q.HEIGHTS.find((x) => x.id === id)!.height })),
    ];
  }

  function heritageStep(q: HumanParams) {
    const now = Q.heritageOf(q);
    return [
      row('heritage', 'Heritage', Q.HERITAGES.map((h) => ({ id: h.id, label: h.label, on: h.id === now })), (id) => apply('heritage', Q.heritagePatch(id, chosen)),
        'pills', 'Sets the skin, face and eye colour. Blend them exactly in Detailed.'),
    ];
  }

  function outfitStep(q: HumanParams) {
    const now = Q.styleOf(q), g = Q.genderOf(q);
    const rows = Q.STYLE_GROUPS.map((group) => {
      const styles = Q.STYLES.filter((s) => s.group === group);
      return row('style', group, styles.map((s) => ({
        id: s.id, label: s.label, on: s.id === now, blocked: Q.styleBlocked(s, q, cat),
        thumb: `quick-thumbs/${s.id}-${s[g] ? g : g === 'man' ? 'woman' : 'man'}.png`,
      })), (id) => apply('style', Q.applyStyle(p(), Q.styleById.get(id)!)), 'thumbs', undefined, (id) => Q.styleBlocked(Q.styleById.get(id)!, p(), cat));
    });
    if (!now) rows.unshift(el('div', { className: 'qb-note qb-own', textContent: 'Wearing an outfit of their own (from Detailed or a ready-made character). Pick a style to replace it.' }));
    return rows;
  }

  function coloursStep(q: HumanParams) {
    const targets = Q.colourTargets(q);
    if (!targets.length) return [el('div', { className: 'qb-note', textContent: "This outfit's colours are fixed. Pick another outfit, or adjust it in Detailed." })];
    return targets.flatMap((t) => {
      const title = targets.length > 1 ? `${t.label}: ` : '';
      if (!t.key)
        return [colourRow('colours', `${title}Colour`, Q.TINTS, t.color, (c) => apply('colours', { outfitTint: c })),
          row('colours', `${title}Fabric`, [{ id: 'as-made', label: 'As made' }, { id: 'solid', label: 'Solid' }].map((o) => ({ ...o, on: (q.outfitPattern ?? 'as-made') === o.id })),
            (id) => apply('colours', { outfitPattern: id as OutfitPattern })),
          el('div', { className: 'qb-note', textContent: 'A colour dyes the whole outfit, keeping its folds and print. Solid takes the print away for one plain colour.' })];
      const set = (patch: { pattern?: string; color?: string; color2?: string }) =>
        apply('colours', { garmentStyles: { ...p().garmentStyles, [t.key]: { pattern: t.pattern, color: t.color, color2: t.color2, ...p().garmentStyles[t.key], ...patch } } });
      return [
        ...(t.patterns.length > 1 ? [row('colours', `${title}Fabric`, t.patterns.map((id) => ({ id, label: Q.patternName(id), on: id === t.pattern })), (id) => set({ pattern: id }))] : []),
        colourRow('colours', `${title}${t.names[0]}`, Q.PALETTE, t.color, (c) => set({ color: c })),
        ...(t.color2 ? [colourRow('colours', `${title}${t.names[1]}`, Q.PALETTE, t.color2, (c) => set({ color2: c }))] : []),
      ];
    });
  }

  function hairStep(q: HumanParams) {
    const man = Q.genderOf(q) === 'man';
    const hc = Q.hairColourOf(q);
    return [
      row('hair', 'Hairstyle', Q.HAIRS.map((h) => ({ ...h, thumb: `quick-thumbs/hair-${h.id}.png`, on: h.id === q.hair })), (id) => {
        // Every hairstyle takes every colour, so the colour stays.
        apply('hair', { hair: id });
      }, 'thumbs'),
      // A short cut's sides and front hairline.
      ...(Q.isShortCut(q.hair)
        ? [
          row('sides', 'Sides', Q.SIDES.map((s) => ({ ...s, on: s.id === Q.cutFor(q.hair, q.hairSides).sides })), (id) => apply('sides', { hairSides: id as HumanParams['hairSides'] })),
          row('hairline', 'Hairline', Q.HAIRLINE_OPTIONS.map((l) => ({ ...l, on: l.id === q.hairline })), (id) => apply('hairline', { hairline: id as HumanParams['hairline'] })),
        ]
        : []),
      // Bald or a skin cut: the colour row colours the beard, if there is one.
      ...(q.hair !== 'none' && q.hair !== 'skin_cut'
        ? [row('hairColour', 'Hair colour', Q.HAIR_COLOURS.map((c) => ({ ...c, on: c.id === hc })), (id) => apply('hairColour', Q.applyHairColour(id)), 'swatches')]
        : man && q.facialHair !== 'none'
          ? [row('hairColour', 'Beard colour', Q.HAIR_COLOURS.map((c) => ({ ...c, on: c.id === Q.beardColourOf(q) })), (id) => apply('hairColour', Q.applyBeardColour(id)), 'swatches')]
          : []),
      ...(man ? [row('beard', 'Facial hair', Q.BEARDS.map((b) => ({ ...b, on: b.id === q.facialHair })), (id) => apply('beard', { facialHair: id as HumanParams['facialHair'] }))] : []),
      row('eyes', 'Eyes', Q.EYES.map((e) => ({ ...e, on: e.id === q.eyes })), (id) => apply('eyes', { eyes: id }), 'swatches'),
      row('expression', 'Expression', Q.EXPRESSION_OPTIONS.map((e) => ({ ...e, on: e.id === q.expression })), (id) => apply('expression', { expression: id as HumanParams['expression'] })),
    ];
  }

  function extrasStep(q: HumanParams) {
    const headwear = Q.outfitHeadwear(q), hat = Q.hatOf(q);
    return [
      row('glasses', 'Glasses', Q.GLASSES.map((o) => ({ ...o, on: o.id === Q.glassesOf(q) })), (id) => apply('glasses', Q.applyGlasses(p(), id))),
      row('hat', 'Hat', Q.HATS.map((o) => ({ ...o, on: o.id === hat })), (id) => apply('hat', Q.applyHat(p(), id), headwear && id !== 'outfit' ? [`The outfit's ${headwear.toLowerCase()} was taken off.`] : []),
        'pills', headwear ? `Wearing the outfit's ${headwear.toLowerCase()}. Pick None to take it off.` : undefined),
      row('jewellery', 'Jewellery & more', Q.JEWELLERY.map((o) => ({ ...o, on: q.accessories.includes(o.id) })), (id) => apply('jewellery', Q.toggleAccessory(p(), id)), 'pills', 'Tap to add or remove; pick as many as you like.'),
      row('earrings', 'Earrings', Q.EARRING_OPTIONS.map((o) => ({ ...o, on: o.id === q.earrings })), (id) => apply('earrings', { earrings: id as HumanParams['earrings'] })),
      ...(q.earrings !== 'none' ? [row('earrings', 'Metal', Q.METALS.map((o) => ({ ...o, on: o.id === q.earringMetal })), (id) => apply('earrings', { earringMetal: id as HumanParams['earringMetal'] }), 'swatches')] : []),
      row('tattoos', 'Tattoos', Q.tattooOptions(q).map((o) => ({ ...o, on: q.tattoos.includes(o.id as HumanParams['tattoos'][number]) })), (id) => {
        const t = id as HumanParams['tattoos'][number], now = p().tattoos;
        apply('tattoos', { tattoos: now.includes(t) ? now.filter((x) => x !== t) : [...now, t] });
      }, 'pills', undefined, (id) => Q.tattooOptions(p()).find((o) => o.id === id)?.blocked),
      row('bag', 'Carry', Q.BAGS.map((o) => ({ ...o, on: o.id === q.carry })), (id) => apply('bag', { carry: id as HumanParams['carry'] })),
      row('held', 'In hand', Q.HELD.map((o) => ({ ...o, on: o.id === q.weapon })), (id) => {
        apply('held', { weapon: id as HumanParams['weapon'] }, id !== 'none' && id !== 'knife' ? ['New moves for it are in Action below.'] : []);
      }),
    ];
  }

  function vehicleStep(q: HumanParams) {
    const current = Q.vehicleOf(q, clip), horse = current === 'horse', designs = current ? liveriesFor(current, q.vehicleStyle) : [];
    const style = <K extends keyof VehicleStyle>(key: K, value: VehicleStyle[K], row: string) =>
      apply(row, { vehicleStyle: { ...p().vehicleStyle, [key]: value } });
    return [
      row('vehicle', 'Travel with', Q.VEHICLES.map(o => ({ ...o, on: o.id === (current ? bodyFor(current, q.vehicleStyle) ?? current : 'none') })), id => {
        if (id === 'none') {
          apply('vehicle', { vehicle: 'none' });
          ctx.playClip('idle');
          return;
        }
        const base = Q.vehicleBase(id as VehicleId | VehicleBody);
        apply('vehicle', Q.vehiclePatch(p(), id as VehicleId | VehicleBody));
        if (current !== base) ctx.playClip(VEHICLE_CLIP[base]);
      }, 'pills', 'Pick a vehicle to try its riding animation. Other vehicle animations switch the model automatically.'),
      ...(current ? [
        colourRow('vehicleColour', horse ? 'Coat colour' : 'Body colour', Q.PALETTE, q.vehicleStyle.color, color => style('color', color, 'vehicleColour')),
        ...(designs.length ? [row('vehicleDesign', 'Design', designs.map(id => ({ id, label: VEHICLE_LIVERY_LABELS[id], on: id === (q.vehicleStyle.livery ?? 'none') })), id => {
          const next: VehicleStyle = { ...p().vehicleStyle };if (id === 'none') delete next.livery;else next.livery = id as VehicleStyle['livery'];
          apply('vehicleDesign', { vehicleStyle: next });
        }, 'pills', 'Race cars carry a number on each door; set it in Detailed.')] : []),
        row('vehicleVariant', horse ? 'Tack style' : 'Style', VEHICLE_VARIANTS.map(id => ({
          id, label: id === 'sport' ? 'Sport' : horse ? 'Traditional' : 'Standard', on: id === q.vehicleStyle.variant,
        })), id => style('variant', id as VehicleStyle['variant'], 'vehicleVariant')),
        ...(current === 'motorcycle' && !q.vehicleStyle.body ? [row('deliveryBox', 'Delivery box', [
          { id: 'off', label: 'Off', on: !q.vehicleStyle.deliveryBox },
          { id: 'on', label: 'On', on: !!q.vehicleStyle.deliveryBox },
        ], id => style('deliveryBox', id === 'on', 'deliveryBox'))] : []),
        ...(!horse ? [row('vehicleFinish', 'Finish', VEHICLE_FINISHES.map(id => ({
          id, label: id[0].toUpperCase() + id.slice(1), on: id === q.vehicleStyle.finish,
        })), id => style('finish', id as VehicleStyle['finish'], 'vehicleFinish'))] : []),
        el('div', { className: 'qb-note', textContent: horse ? 'Adjust mane and tack colours in Detailed.' : 'Adjust trim and seat colours in Detailed.' }),
      ] : []),
    ];
  }

  function actionStep(q: HumanParams) {
    return [
      row('action', 'Play', Q.actions(q,clip).map((a) => ({ id: a.id, label: clipById.get(a.id)?.name.replace(/ \((chair|low ready|guard)\)$/, '') ?? a.id, on: a.id === clip })), (id) => {
        chosen.add('action');
        ctx.playClip(id);
        say(`Playing ${clipById.get(id)?.name ?? id}.`);
      }, 'pills', 'All animations are in the bar above the character.'),
    ];
  }

  const build: Record<StepId, (q: HumanParams) => Node[]> = { body: bodyStep, heritage: heritageStep, outfit: outfitStep, colours: coloursStep, hair: hairStep, extras: extrasStep, vehicle:vehicleStep, action: actionStep };
  /** One line on where each step stands. */
  const nowText: Partial<Record<StepId, (q: HumanParams) => string>> = {
    body: (q) => [Q.genderOf(q) === 'man' ? 'Man' : 'Woman', Q.AGES.find((a) => a.id === Q.ageOf(q))!.label, Q.BUILDS.find((b) => b.id === Q.buildOf(q))!.label].join(' · '),
    heritage: (q) => Q.HERITAGES.find((h) => h.id === Q.heritageOf(q))!.label,
    outfit: (q) => Q.styleById.get(Q.styleOf(q) ?? '')?.label ?? 'Their own',
    hair: (q) => Q.HAIRS.find((h) => h.id === q.hair)?.label ?? 'Their own',
    vehicle:(q)=>{const id=Q.vehicleOf(q,clip);return id?vehicleName(id,q.vehicleStyle):'On foot';},
    action: () => clipById.get(clip)?.name ?? 'Bind pose',
  };

  /** The same character with a different face, keeping everything else. */
  function freshFace() {
    const next = newFace(p(), Math.floor(Math.random() * 1e6), cat);
    store.set({ seed: next.seed, modifiers: next.modifiers, eyebrows: next.eyebrows });
    store.emit('sync');
    toast('A new face, keeping everything you chose. Undo brings the last one back.');
  }

  // --- Surprise me, Start over, ready-made characters ----------------------------------------
  const pickOne = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
  const surpriseNames = () => SURPRISE_OPTIONS.filter((o) => surpriseScopes.has(o.id)).map((o) => o.label).join(' · ');
  /** Random choices for the ticked groups only, valid together (one rebuild). */
  function surprise() {
    const names = surpriseNames();
    if (!names) return;
    const on = (scope: SurpriseScope) => surpriseScopes.has(scope);
    let q: HumanParams = { ...p() };
    const set = (patch: Q.Patch) => (q = { ...q, ...patch });
    const extraId = (id: string) => Q.GLASSES.some((g) => g.id === id) || Q.JEWELLERY.some((j) => j.id === id) || Q.HATS.some((h) => h.id === id);
    const oldExtras = {
      accessories: q.accessories.filter(extraId), hat: q.hat, earrings: q.earrings, earringMetal: q.earringMetal,
      tattoos: [...q.tattoos], carry: q.carry, weapon: q.weapon,
    };

    if (on('body')) {
      const beforeBody = q;
      // A gender flip is only safe when Outfit is also included; it can refit
      // hair and clothes, so preserve hair and facial hair if Hair & face is off.
      if (on('outfit')) {
        set(Q.genderPatch(q, pickOne(['man', 'woman'] as const), new Set([...chosen, 'hair'])).patch);
        if (!on('hairFace')) set({ facialHair: beforeBody.facialHair });
      }
      set({ age: yearsToAge(pickOne([24, 30, 35, 42, 52, 64])) });
      const b = pickOne(Q.BUILDS); set({ muscle: b.muscle, weight: b.weight });
      set({ height: pickOne(Q.HEIGHTS).height });
    }
    const g = Q.genderOf(q);
    if (on('heritage')) {
      const oldEyebrows = q.eyebrows;
      set(Q.heritagePatch(pickOne(Q.HERITAGES).id, new Set([...chosen, 'eyes'])));
      if (!on('hairFace')) set({ eyebrows: oldEyebrows });
    }
    if (on('outfit')) {
      const ok = Q.STYLES.filter((s) => !Q.styleBlocked(s, q, cat));
      if (ok.length) set(Q.applyStyle(q, pickOne(ok)));
      // A style can fill in its own hat/carry/accessories. An unticked Extras
      // group must keep the extras that were already on the character.
      if (!on('extras')) {
        set({ accessories: [...q.accessories.filter((a) => !extraId(a)), ...oldExtras.accessories] });
        set({ hat: 'none' });
        if (oldExtras.hat !== 'none') set(Q.applyHat(q, oldExtras.hat));
        set({ earrings: oldExtras.earrings, earringMetal: oldExtras.earringMetal, tattoos: [...oldExtras.tattoos], carry: oldExtras.carry, weapon: oldExtras.weapon });
      }
    }
    if (on('colours'))
      for (const t of Q.colourTargets(q)) {
        if (!t.key) set({ outfitTint: pickOne(Q.TINTS).swatch! });
        else set({ garmentStyles: { ...q.garmentStyles, [t.key]: { pattern: pickOne(t.patterns), color: pickOne(Q.PALETTE).swatch, color2: pickOne(Q.PALETTE).swatch } } });
      }
    if (on('hairFace')) {
      set({ hair: pickOne(Q.SURPRISE_HAIR[g]) });
      set({ hairSides: pickOne(['auto', 'auto', 'taper', 'skin'] as const) });
      set({ hairline: Math.random() < 0.3 ? 'straight' : 'natural' });
      const ok = Q.HAIR_COLOURS.filter((c) => !['pink', 'blue', 'purple'].includes(c.id));
      set(Q.applyHairColour(Math.random() < 0.5 ? 'natural' : pickOne(ok).id));
      set({ facialHair: g === 'man' ? pickOne(['none', 'none', 'stubble', 'mustache', 'goatee', 'short_beard', 'full_beard'] as const) : 'none' });
      const dark = Q.heritageOf(q) !== 'caucasian';
      set({ eyes: pickOne(dark ? ['blackbrown', 'darkbrown', 'brown'] : Q.EYES.map((e) => e.id)) });
      set({ expression: pickOne(['neutral', 'neutral', 'happy', 'determined'] as const) });
    }
    if (on('extras')) {
      set(Q.applyGlasses(q, pickOne(Q.GLASSES).id));
      set(Q.applyHat(q, pickOne(Q.HATS).id));
      const jewelPool = Q.JEWELLERY.map((j) => j.id);
      const jewelPicks: string[] = [], jewelBag = [...jewelPool];
      const jewelCount = pickOne([0, 1, 1, 2, 2]);
      for (let i = 0; i < jewelCount; i++) jewelPicks.push(jewelBag.splice(Math.floor(Math.random() * jewelBag.length), 1)[0]);
      set({ accessories: [...q.accessories.filter((a) => !jewelPool.includes(a)), ...jewelPicks] });
      set({ earrings: pickOne(Q.EARRING_OPTIONS).id as HumanParams['earrings'] });
      if (q.earrings !== 'none') set({ earringMetal: pickOne(Q.METALS).id as HumanParams['earringMetal'] });
      if (yearsToAge(q.age) >= 18) {
        const tattooBag = Q.tattooOptions(q).filter((o) => !o.blocked).map((o) => o.id as HumanParams['tattoos'][number]);
        const tattooPicks: HumanParams['tattoos'] = [];
        const tattooCount = pickOne([0, 0, 1, 1, 2]);
        for (let i = 0; i < tattooCount && tattooBag.length; i++) tattooPicks.push(tattooBag.splice(Math.floor(Math.random() * tattooBag.length), 1)[0]);
        set({ tattoos: tattooPicks });
      } else set({ tattoos: [] });
      set({ carry: pickOne(Q.BAGS).id as HumanParams['carry'] });
      set({ weapon: pickOne(Q.HELD).id as HumanParams['weapon'] });
    }
    let nextClip: string | undefined;
    if (on('vehicle')) {
      const vehicle = pickOne(Q.VEHICLES).id;
      if (vehicle === 'none') set({ vehicle: 'none' });
      else {
        const v = vehicle as VehicleId | VehicleBody;
        set(Q.vehiclePatch(q, v));
        nextClip = VEHICLE_CLIP[Q.vehicleBase(v)];
      }
    }
    if (on('action')) {
      const actions = Q.actions(q, clip);
      if (actions.length) nextClip = pickOne(actions).id;
    }
    if (!on('action') && (on('extras') || on('vehicle')) && !nextClip && !Q.actions(q, clip).some((a) => a.id === clip)) nextClip = 'idle';
    const seed = on('hairFace') ? Math.floor(Math.random() * 1e6) : q.seed;
    const nextFace = on('hairFace') ? newFace(q, seed, cat) : q;
    // Randomised rows no longer count as manual picks; unchecked picks stay marked.
    for (const scope of SURPRISE_OPTIONS) if (on(scope.id)) {
      for (const row of ROWS[scope.rows]) chosen.delete(row);
    }
    store.replaceAll({ ...nextFace, name: 'character', seed });
    if (nextClip) ctx.playClip(nextClip);
    toast(`Randomised: ${names}. Untick a group above to keep it next time.`);
  }

  function readyMade() {
    const names = Object.keys(PRESETS);
    const shown = allReady ? names : names.slice(0, READY_SHOWN);
    const list = el('div', { className: 'qb-opts qb-pills', role: 'group', ariaLabel: 'Ready-made characters' });
    for (const name of shown) {
      const b = el('button', { className: 'qb-opt', textContent: name.replace(/^The /, '') });
      b.dataset.k = `ready:${name}`;
      b.addEventListener('click', () => replace({ ...DEFAULT_PARAMS, ...PRESETS[name], name, detail: p().detail }, `${name} is ready. Change anything below to make it yours.`));
      list.append(b);
    }
    const more = el('button', { className: 'qb-opt qb-more', textContent: allReady ? 'Show fewer' : `Show all ${names.length}` });
    more.dataset.k = 'ready:more';
    more.addEventListener('click', () => {
      allReady = !allReady;
      render();
    });
    list.append(more);
    return el('section', { className: 'qb-step qb-ready' },
      el('div', { className: 'qb-head' }, el('h2', {}, 'Start from a ready-made character ', el('span', { className: 'qb-opt-tag', textContent: '(optional)' }))), list);
  }

  // --- Rendering ---------------------------------------------------------------------------------
  function sentence(q: HumanParams) {
    const s = el('p', { className: 'qb-sentence' });
    for (const part of Q.summary(q)) {
      const gap = /^[,.]/.test(part.text) || !s.childNodes.length ? '' : ' ';
      if (gap) s.append(gap);
      if (!part.step) {
        s.append(part.text);
        continue;
      }
      const b = el('button', { className: 'qb-chip', textContent: part.text, title: `Change in ${STEPS.find((x) => x.id === part.step)!.title}` });
      b.dataset.k = `chip:${part.step}:${part.text}`;
      b.addEventListener('click', () => focusStep(part.step as StepId));
      s.append(b);
    }
    return s;
  }
  function focusStep(id: StepId) {
    const sec = root.querySelector<HTMLElement>(`[data-step="${id}"]`);
    if (!sec) return;
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    sec.classList.remove('flash');
    void sec.offsetWidth;
    sec.classList.add('flash');
    sec.querySelector<HTMLElement>('.qb-opt.on, .qb-opt')?.focus({ preventScroll: true });
  }

  function surpriseSettings() {
    const list = el('div', { className: 'qb-scope-list', role: 'group', ariaLabel: 'Choose what Surprise me randomises' });
    for (const option of SURPRISE_OPTIONS) {
      const input = el('input', { type: 'checkbox', checked: surpriseScopes.has(option.id) });
      input.dataset.k = `surprise:${option.id}`;
      input.dataset.scope = option.id;
      input.addEventListener('change', () => {
        if (input.checked) surpriseScopes.add(option.id); else surpriseScopes.delete(option.id);
        saveSurpriseScopes(); render();
        say(`Surprise me will randomise: ${surpriseNames() || 'nothing yet'}.`);
      });
      list.append(el('label', { className: 'qb-scope-chip', title: `${option.label}: ${option.hint}` }, input, el('span', { textContent: option.label })));
    }
    const defaults = el('button', { type: 'button', className: 'qb-scope-default', textContent: 'Defaults', title: 'Restore the default groups: face and extras included' });
    defaults.dataset.k = 'surprise:defaults';
    defaults.addEventListener('click', () => {
      surpriseScopes = defaultSurpriseScopes(); saveSurpriseScopes(); render();
      say('Surprise me defaults restored: face and extras included.');
    });
    return el('section', { className: 'qb-surprise', ariaLabel: 'Surprise me settings' },
      el('div', { className: 'qb-surprise-head' }, el('span', { className: 'qb-surprise-title', textContent: 'Surprise me includes' }), defaults),
      list,
      el('p', { className: 'qb-surprise-note', textContent: 'Ticked groups are always randomised; unticked groups stay as they are. Defaults include a new face and extras. Gear changes can reset the preview clip to fit.' }),
    );
  }

  function render() {
    if (document.body.dataset.mode !== 'quick') {
      changed = false;
      note = '';
      return;
    }
    const q = p();
    // Focus comes back to the same control after the redraw (some rows share keys, so by position too).
    const active = document.activeElement as HTMLElement | null, focused = root.contains(active) ? active?.dataset?.k : undefined;
    const focusedAt = focused ? [...root.querySelectorAll(`[data-k="${CSS.escape(focused)}"]`)].indexOf(active!) : -1;
    const undo = el('button', { className: 'qb-act', textContent: '↶ Undo', title: 'Undo (Ctrl/Cmd+Z)', disabled: !hist.canUndo() });
    undo.addEventListener('click', () => hist.undo());
    const redo = el('button', { className: 'qb-act', textContent: '↷ Redo', title: 'Redo (Shift+Ctrl/Cmd+Z)', disabled: !hist.canRedo() });
    redo.addEventListener('click', () => hist.redo());
    const included = surpriseNames();
    const surpriseBtn = el('button', {
      className: 'qb-act primary', textContent: '🎲 Surprise me', disabled: !included,
      title: included ? `Randomise only: ${included}` : 'Choose at least one group under Surprise me includes',
    });
    surpriseBtn.addEventListener('click', surprise);
    const faceBtn = el('button', { className: 'qb-act', textContent: '☺ New face', title: 'A different face, keeping everything you chose' });
    faceBtn.addEventListener('click', freshFace);
    const restart = el('button', { className: 'qb-act', textContent: 'Start over', title: 'Back to a plain starting character' });
    restart.addEventListener('click', () => replace({ ...DEFAULT_PARAMS, name: 'character', detail: q.detail }, 'Started over. Undo brings your character back.'));
    for (const [b, k] of [[undo, 'act:undo'], [redo, 'act:redo'], [surpriseBtn, 'act:surprise'], [faceBtn, 'act:new-face'], [restart, 'act:restart']] as const) b.dataset.k = k;

    const steps = STEPS.map((s, i) => {
      const done = ROWS[s.id].some((r) => chosen.has(r));
      const head = el('div', { className: 'qb-head' },
        el('span', { className: `qb-num${done ? ' done' : ''}`, textContent: done ? '✓' : String(i + 1), ariaHidden: 'true' }),
        el('h2', {}, s.title, ...(done ? [el('span', { className: 'sr-only', textContent: ' (chosen)' })] : [])), el('span', { className: 'qb-now', textContent: nowText[s.id]?.(q) ?? '' }));
      const sec = el('section', { className: 'qb-step' }, head, ...build[s.id](q));
      sec.dataset.step = s.id;
      if (s.detailed) {
        const fine = el('button', { className: 'qb-fine', textContent: `Fine-tune ${s.title.toLowerCase()} in Detailed ›` });
        fine.dataset.k = `fine:${s.id}`;
        fine.addEventListener('click', () => fineTune(s.detailed));
        sec.append(fine);
      }
      return sec;
    });

    root.replaceChildren(
      el('section', { className: 'qb-summary' },
        el('div', { className: 'qb-kicker', textContent: 'Your character' }), sentence(q),
        el('div', { className: 'qb-actions' }, undo, redo, surpriseBtn, faceBtn, restart),
        el('div', { className: 'qb-hint', textContent: 'Tap any option below: the character updates as you go. Tap a highlighted word above to jump to it.' }),
        surpriseSettings()),
      readyMade(),
      ...steps,
      el('section', { className: 'qb-done' },
        el('p', { textContent: "Happy with your character? Download it with the button under the character, or share it." }),
        (() => {
          const b = el('button', { textContent: 'Fine-tune everything in Detailed ›' });
          b.dataset.k = 'fine:all';
          b.addEventListener('click', () => setMode('detailed'));
          return b;
        })()),
      toastEl,
      live,
    );
    // One stop per row for Tab: the picked option, or the first.
    for (const list of root.querySelectorAll<HTMLElement>('.qb-opts')) {
      const opts = [...list.querySelectorAll<HTMLElement>('.qb-opt')];
      const stop = opts.find((b) => b.classList.contains('on')) ?? opts[0];
      for (const b of opts) b.tabIndex = b === stop ? 0 : -1;
    }
    if (focused) {
      const same = root.querySelectorAll<HTMLElement>(`[data-k="${CSS.escape(focused)}"]`);
      (same[focusedAt] ?? same[0])?.focus({ preventScroll: true });
    }
    if (changed) say([Q.summary(q).map((x) => x.text).join(' ').replace(/ ([,.])/g, '$1'), note].filter(Boolean).join(' '));
    changed = false;
    note = '';
  }
  // Arrow keys move along a row, Home and End to its ends; the focused option becomes the row's Tab stop.
  root.addEventListener('keydown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.qb-opts .qb-opt');
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!b || e.altKey || e.ctrlKey || e.metaKey || (step === undefined && e.key !== 'Home' && e.key !== 'End')) return;
    const opts = [...b.closest('.qb-opts')!.querySelectorAll<HTMLElement>('.qb-opt')], i = opts.indexOf(b);
    const next = opts[e.key === 'Home' ? 0 : e.key === 'End' ? opts.length - 1 : (i + step! + opts.length) % opts.length];
    e.preventDefault();
    next.focus();
  });
  root.addEventListener('focusin', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.qb-opts .qb-opt');
    if (!b) return;
    for (const o of b.closest('.qb-opts')!.querySelectorAll<HTMLElement>('.qb-opt')) o.tabIndex = o === b ? 0 : -1;
  });

  let queued = 0;
  const later = () => {
    if (!queued) queued = requestAnimationFrame(() => {
      queued = 0;
      render();
    });
  };
  store.on('params', later);
  store.on('sync', later);
  store.on('clip', (id) => {
    clip = id;
    later();
  });
  hist.onChange(later);

  // New visitors start in Quick build; people who already made a character keep Detailed until
  // they switch (then their choice is remembered).
  const stored = (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  setMode((stored(MODE_KEY) as Mode | null) ?? (stored('3dgen.human') !== null ? 'detailed' : 'quick'), false);
  // From here on, a change to the character (a tap, Undo, a link or Assist) is described aloud.
  store.on('params', () => {
    if (document.body.dataset.mode === 'quick') changed = true;
  });
}
