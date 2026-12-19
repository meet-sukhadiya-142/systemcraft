'use strict';

const stages = [...document.querySelectorAll('#journey .stage')];
const designs = [...document.querySelectorAll('.designs article')];
const map = document.querySelector('#map');
const inspector = map.querySelector('.inspector');
const picker = map.querySelector('#flow');
const nodes = [...map.querySelectorAll('.node')];
const wires = [...map.querySelectorAll('.wire')];
const articles = [...inspector.querySelectorAll('article')];
const compact = window.matchMedia('(max-width: 980px)');
let current;

function selectStage(design) {
  for (const item of designs) item.hidden = item !== design;
  for (const link of stages) {
    if (link.hash === '#' + design.id) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
}

function selectDetail(article) {
  current = article;
  const route = new Set(article.dataset.route?.split(' '));
  picker.value = route.size ? article.id : picker.options[0].value;
  for (const item of articles) item.hidden = item !== article;
  for (const node of nodes) {
    const id = node.getAttribute('aria-controls');
    if (id === article.id) node.setAttribute('aria-current', 'true');
    else node.removeAttribute('aria-current');
    node.classList.toggle('on-route', route.has(id));
  }
  for (const wire of wires) {
    wire.classList.toggle('on-route', wire.dataset.link.split(' ').every(id => route.has(id)));
  }
}

function navigate(article, reveal) {
  const fragment = '#' + article.id;
  if (location.hash !== fragment) history.pushState(null, '', fragment);
  if (designs.includes(article)) {
    selectStage(article);
    article.scrollIntoView({block: 'nearest'});
    article.focus({preventScroll: true});
    return;
  }
  selectDetail(article);
  if (reveal) {
    const target = compact.matches ? inspector : map;
    target.scrollIntoView({block: 'nearest'});
    article.focus({preventScroll: true});
  }
}

document.addEventListener('click', event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const link = event.target.closest('a[href^="#"]');
  const article = link && [...designs, ...articles].find(item => '#' + item.id === link.hash);
  if (!article) return;
  event.preventDefault();
  navigate(article, true);
});

picker.addEventListener('change', () => {
  navigate(document.getElementById(picker.value), compact.matches);
});

function step(direction) {
  const group = articles.filter(item => Boolean(item.dataset.route) === Boolean(current.dataset.route));
  navigate(group[(group.indexOf(current) + direction + group.length) % group.length], false);
}

document.querySelector('#previous').addEventListener('click', () => step(-1));
document.querySelector('#next').addEventListener('click', () => step(1));

function restoreDetail() {
  const design = designs.find(item => '#' + item.id === location.hash);
  if (design || !current || !location.hash || location.hash === '#architecture') {
    selectStage(design || designs[0]);
    if (design) design.scrollIntoView({block: 'nearest'});
  }
  const article = articles.find(item => '#' + item.id === location.hash);
  if (article) {
    selectDetail(article);
    (compact.matches ? inspector : map).scrollIntoView({block: 'start'});
  } else if (!current || !location.hash || location.hash === '#architecture') {
    selectDetail(document.getElementById(picker.options[0].value));
  }
}

const navigation = [...document.querySelectorAll('.masthead nav a')];
const masthead = document.querySelector('.masthead');
function markSection() {
  const edge = masthead.offsetHeight + 48;
  const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  const active = atEnd ? navigation.at(-1) : navigation.findLast(link =>
    document.getElementById(link.hash.slice(1)).getBoundingClientRect().top <= edge);
  for (const link of navigation) {
    if (link === (active || navigation[0])) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

document.documentElement.classList.add('enhanced');
restoreDetail();
markSection();
window.addEventListener('popstate', restoreDetail);
window.addEventListener('scroll', markSection, {passive: true});
window.addEventListener('resize', markSection);

// The one-page PDF omits the on-screen detail targets.
window.addEventListener('beforeprint', () => {
  if (location.hash !== '#note') return;
  for (const stage of stages) stage.removeAttribute('href');
  window.addEventListener('afterprint', () => {
    for (const stage of stages) stage.setAttribute('href', '#' + stage.getAttribute('aria-controls'));
  }, {once: true});
});
