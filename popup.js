const i18n = (key, subs) => chrome.i18n.getMessage(key, subs);

const btn     = document.getElementById('toggle-btn');
const label   = document.getElementById('btn-label');
const status  = document.getElementById('status');
const hint    = document.getElementById('video-hint');
const main    = document.getElementById('main');
const unsupported = document.getElementById('unsupported');
const positionSection = document.getElementById('position-section');
const positionLabel   = document.getElementById('position-label');
const positionRadios  = document.querySelectorAll('input[name="bt-position"]');

// 초기 텍스트 즉시 적용
label.textContent       = i18n('toggleOn');
status.textContent      = i18n('statusInactive');
unsupported.textContent = i18n('unsupported');
positionLabel.textContent = i18n('positionLabel');
document.getElementById('about-desc').textContent = i18n('aboutDesc');

chrome.storage.sync.get(['btnPosition'], (res) => {
  const current = res?.btnPosition || 'top-left';
  for (const radio of positionRadios) {
    radio.checked = radio.value === current;
  }
});

for (const radio of positionRadios) {
  radio.addEventListener('change', () => {
    if (radio.checked) chrome.storage.sync.set({ btnPosition: radio.value });
  });
}

let currentlyActive = false;

function applyState(isActive) {
  currentlyActive = isActive;
  if (isActive) {
    btn.disabled = false;
    btn.classList.add('active');
    label.textContent = i18n('toggleOff');
    status.textContent = i18n('statusActive');
    status.classList.add('active');
    hint.textContent = '';
    hint.className = '';
  } else {
    btn.classList.remove('active');
    label.textContent = i18n('toggleOn');
    status.textContent = i18n('statusInactive');
    status.classList.remove('active');
  }
}

async function refreshVideoHint(tab, msgOpts) {
  if (currentlyActive) return; // 활성 중일 땐 힌트 불필요
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { action: 'getVideos' }, msgOpts);
    const count = res?.count ?? 0;
    if (count === 0) {
      btn.disabled = true;
      hint.textContent = i18n('noVideo');
      hint.className = 'warn';
    } else if (count > 1) {
      btn.disabled = false;
      hint.textContent = i18n('multiVideo', [String(count)]);
      hint.className = '';
    } else {
      btn.disabled = false;
      hint.textContent = '';
      hint.className = '';
    }
  } catch {
    hint.textContent = '';
  }
}

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab.url ?? '';

  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    unsupported.style.display = 'block';
    return;
  }

  main.style.display = 'block';
  positionSection.style.display = 'block';

  const msgOpts = { frameId: 0 };

  try {
    const res = await chrome.tabs.sendMessage(tab.id, { action: 'getState' }, msgOpts);
    applyState(res?.isActive ?? false);
  } catch {
    applyState(false);
  }

  await refreshVideoHint(tab, msgOpts);

  btn.addEventListener('click', async () => {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { action: 'toggle' }, msgOpts);
      applyState(res?.isActive ?? false);
      await refreshVideoHint(tab, msgOpts);
    } catch {}
  });
})();
