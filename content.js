(function () {
  'use strict';

  let isActive = false;
  let targetEl = null;
  let wrapper = null;
  let exitBtn = null;
  let originalParent = null;
  let originalNextSibling = null;
  let savedStyles = {};

  // --- 플로팅 버튼 ---
  let floatBtn = null;
  let hideTimer = null;
  let hoveredVideo = null;
  let floatPosition = 'top-left';
  const FLOAT_MIN_OPACITY = 0.7;
  const FLOAT_PROXIMITY_RADIUS = 160;

  chrome.storage.sync.get(['btnPosition'], (res) => {
    if (res?.btnPosition) floatPosition = res.btnPosition;
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.btnPosition) floatPosition = changes.btnPosition.newValue || 'top-left';
  });

  function createFloatBtn() {
    floatBtn = document.createElement('button');
    floatBtn.className = 'bt-float-btn';
    floatBtn.title = chrome.i18n.getMessage('floatBtnTitle');
    floatBtn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 36 36" fill="none">
        <rect x="3" y="7" width="30" height="22" rx="1.5" stroke="white" stroke-width="2.5"/>
        <rect x="7" y="11" width="22" height="14" fill="white" opacity="0.3" rx="0.5"/>
        <path d="M1 5h34v26H1z" stroke="white" stroke-width="1.2" stroke-dasharray="2 2" opacity="0.6"/>
      </svg>
      <span>${chrome.i18n.getMessage('floatBtnLabel')}</span>
    `;
    floatBtn.addEventListener('mouseenter', () => {
      clearTimeout(hideTimer);
      floatBtn.style.setProperty('opacity', '1', 'important');
    });
    floatBtn.addEventListener('mouseleave', scheduleHide);
    floatBtn.addEventListener('click', () => {
      if (hoveredVideo) activateForVideo(hoveredVideo);
    });
    document.body.appendChild(floatBtn);
  }

  const MARGIN = 12;

  // 영상 사각형 기준 8방향 위치 계산 (top/left + 정렬용 transform)
  function computeFloatPosition(rect) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    switch (floatPosition) {
      case 'top':          return { top: rect.top + MARGIN, left: cx, tx: '-50%', ty: '0' };
      case 'top-right':    return { top: rect.top + MARGIN, left: rect.right - MARGIN, tx: '-100%', ty: '0' };
      case 'right':        return { top: cy, left: rect.right - MARGIN, tx: '-100%', ty: '-50%' };
      case 'bottom-right':  return { top: rect.bottom - MARGIN, left: rect.right - MARGIN, tx: '-100%', ty: '-100%' };
      case 'bottom':        return { top: rect.bottom - MARGIN, left: cx, tx: '-50%', ty: '-100%' };
      case 'bottom-left':   return { top: rect.bottom - MARGIN, left: rect.left + MARGIN, tx: '0', ty: '-100%' };
      case 'left':          return { top: cy, left: rect.left + MARGIN, tx: '0', ty: '-50%' };
      default:               return { top: rect.top + MARGIN, left: rect.left + MARGIN, tx: '0', ty: '0' }; // top-left
    }
  }

  function showFloatBtn(video) {
    const rect = video.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) return;

    clearTimeout(hideTimer);
    const wasVisible = floatBtn.classList.contains('bt-float-visible');
    hoveredVideo = video;

    const pos = computeFloatPosition(rect);
    floatBtn.style.top = pos.top + 'px';
    floatBtn.style.left = pos.left + 'px';
    floatBtn.style.setProperty('transform', `translate(${pos.tx}, ${pos.ty})`, 'important');
    if (!wasVisible) {
      floatBtn.style.setProperty('opacity', String(FLOAT_MIN_OPACITY), 'important');
    }
    floatBtn.classList.add('bt-float-visible');
  }

  function scheduleHide() {
    hideTimer = setTimeout(() => {
      floatBtn.classList.remove('bt-float-visible');
      floatBtn.style.setProperty('opacity', '0', 'important');
      hoveredVideo = null;
    }, 350);
  }

  // 오버레이 div를 우회: mousemove + 좌표 기반으로 video 위치 직접 확인
  function getVideoAtPoint(x, y) {
    const vpArea = window.innerWidth * window.innerHeight;
    for (const video of document.querySelectorAll('video')) {
      const r = video.getBoundingClientRect();
      if (r.width < 120 || r.height < 80) continue;
      // 뷰포트 면적의 10% 미만 → 썸네일/미리보기로 판단하고 무시
      if ((r.width * r.height) / vpArea < 0.1) continue;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return video;
    }
    return null;
  }

  function updateFloatBtnProximity(x, y) {
    if (!floatBtn.classList.contains('bt-float-visible')) return;
    if (floatBtn.matches(':hover')) return; // 버튼에 직접 호버 중이면 mouseenter가 설정한 100%를 유지
    const r = floatBtn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dist = Math.hypot(x - cx, y - cy);
    const t = Math.min(1, Math.max(0, 1 - dist / FLOAT_PROXIMITY_RADIUS));
    const opacity = FLOAT_MIN_OPACITY + (1 - FLOAT_MIN_OPACITY) * t;
    floatBtn.style.setProperty('opacity', String(opacity), 'important');
  }

  let moveTimer = null;
  document.addEventListener('mousemove', (e) => {
    if (isActive) return;
    updateFloatBtnProximity(e.clientX, e.clientY);
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      const video = getVideoAtPoint(e.clientX, e.clientY);
      if (video) {
        showFloatBtn(video);
      } else if (!floatBtn.matches(':hover')) {
        scheduleHide();
      }
    }, 30);
  });

  // --- 적격 영상 탐색 ---
  function getEligibleVideos() {
    const vpArea = window.innerWidth * window.innerHeight;
    return Array.from(document.querySelectorAll('video')).filter(v => {
      const r = v.getBoundingClientRect();
      if (r.width < 120 || r.height < 80) return false;
      if ((r.width * r.height) / vpArea < 0.1) return false;
      return true;
    });
  }

  function findBestVideo() {
    const videos = getEligibleVideos();
    if (videos.length === 0) return null;
    return videos.reduce((best, v) => {
      const r = v.getBoundingClientRect();
      const br = best.getBoundingClientRect();
      return (r.width * r.height) > (br.width * br.height) ? v : best;
    });
  }

  // --- 시어터 모드 ---
  const PLAYER_SELECTORS = ['#movie_player', '.video-player', '.webplayer-internal-gui', '.html5-video-player'];

  function findPlayerForVideo(video) {
    for (const sel of PLAYER_SELECTORS) {
      const el = video.closest(sel);
      if (el) return el;
    }
    return video;
  }

  function activateForVideo(video) {
    const player = findPlayerForVideo(video);

    targetEl = player;
    isActive = true;
    originalParent = player.parentNode;
    originalNextSibling = player.nextSibling;
    savedStyles = {
      position: player.style.position,
      width: player.style.width,
      height: player.style.height,
      top: player.style.top,
      left: player.style.left,
    };

    wrapper = document.createElement('div');
    wrapper.className = 'bt-wrapper';

    exitBtn = document.createElement('button');
    exitBtn.className = 'bt-exit-btn';
    exitBtn.innerHTML = `
      <svg width="11" height="11" viewBox="0 0 14 14" fill="none">
        <line x1="1" y1="1" x2="13" y2="13" stroke="white" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="13" y1="1" x2="1" y2="13" stroke="white" stroke-width="2.2" stroke-linecap="round"/>
      </svg>
      ${chrome.i18n.getMessage('exitBtn')}
    `;
    exitBtn.classList.add('bt-exit-pos-' + floatPosition);
    exitBtn.addEventListener('click', deactivate);

    wrapper.appendChild(exitBtn);
    wrapper.appendChild(player);
    document.body.appendChild(wrapper);

    player.style.setProperty('position', 'absolute', 'important');
    player.style.setProperty('width', '100%', 'important');
    player.style.setProperty('height', '100%', 'important');
    player.style.setProperty('top', '0', 'important');
    player.style.setProperty('left', '0', 'important');

    floatBtn.classList.remove('bt-float-visible');
    document.documentElement.classList.add('bt-mode');
    window.dispatchEvent(new Event('resize'));
  }

  function deactivate() {
    if (!isActive || !targetEl) return;

    if (originalParent) {
      if (originalNextSibling && originalNextSibling.parentNode === originalParent) {
        originalParent.insertBefore(targetEl, originalNextSibling);
      } else {
        originalParent.appendChild(targetEl);
      }
    }

    Object.assign(targetEl.style, savedStyles);

    if (wrapper) {
      wrapper.remove();
      wrapper = null;
    }

    document.documentElement.classList.remove('bt-mode');
    window.dispatchEvent(new Event('resize'));

    exitBtn = null;
    isActive = false;
    targetEl = null;
    originalParent = null;
    originalNextSibling = null;
    savedStyles = {};
  }

  // Esc 종료
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && isActive) deactivate();
  });

  // 팝업 메시지
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === 'toggle') {
      if (isActive) {
        deactivate();
      } else {
        const target = hoveredVideo || findBestVideo();
        if (target) activateForVideo(target);
      }
      sendResponse({ isActive });
    } else if (msg.action === 'getState') {
      sendResponse({ isActive });
    } else if (msg.action === 'getVideos') {
      sendResponse({ count: getEligibleVideos().length });
    }
  });

  createFloatBtn();
})();
