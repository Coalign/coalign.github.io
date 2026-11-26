const menuButton = document.querySelector('.menu-toggle');
const navigation = document.getElementById('navigation');
const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
const questions = [...document.querySelectorAll('.faq-list details')];
const reviewedButton = document.getElementById('mark-reviewed');
const resetButton = document.getElementById('reset-review');
const decisionResult = document.getElementById('decision-result');

function setMenu(open) {
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  navigation.classList.toggle('is-open', open);
}
menuButton.addEventListener('click', () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true'));
navigation.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menuButton.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menuButton.focus();
  }
});
window.matchMedia('(min-width: 641px)').addEventListener('change', (event) => {
  if (event.matches) setMenu(false);
});

function writeUrl(update) {
  const url = new URL(window.location.href);
  update(url.searchParams);
  if (url.href !== window.location.href) history.pushState(null, '', url);
}

function selectTab(tab, { focus = false, save = true } = {}) {
  tabs.forEach((item) => {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
  });
  if (save) writeUrl((params) => params.set('tab', tab.id.replace('tab-', '')));
  if (focus) tab.focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      selectTab(tabs[next], { focus: true });
    }
  });
});
document.querySelectorAll('[data-select-tab]').forEach((button) => {
  button.addEventListener('click', () => selectTab(document.getElementById(`tab-${button.dataset.selectTab}`), { focus: true }));
});

function setReviewed(reviewed, { focus = false, save = true } = {}) {
  reviewedButton.hidden = reviewed;
  decisionResult.hidden = !reviewed;
  if (save) writeUrl((params) => {
    if (reviewed) params.set('review', 'done');
    else params.delete('review');
  });
  if (focus) (reviewed ? resetButton : reviewedButton).focus();
}
reviewedButton.addEventListener('click', () => setReviewed(true, { focus: true }));
resetButton.addEventListener('click', () => setReviewed(false, { focus: true }));

questions.forEach((question) => {
  question.addEventListener('toggle', () => writeUrl((params) => {
    params.delete('faq');
    questions.filter((item) => item.open).forEach((item) => params.append('faq', item.id));
  }));
});

function restoreUrlState() {
  const params = new URLSearchParams(window.location.search);
  const tab = tabs.find((item) => item.id === `tab-${params.get('tab')}`) || tabs[0];
  selectTab(tab, { save: false });
  setReviewed(params.get('review') === 'done', { save: false });
  const openQuestions = new Set(params.getAll('faq'));
  questions.forEach((question) => { question.open = openQuestions.has(question.id); });
}
window.addEventListener('popstate', restoreUrlState);
restoreUrlState();

document.getElementById('year').textContent = new Date().getFullYear();
