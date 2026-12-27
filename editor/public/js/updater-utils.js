// 更新模块纯函数（供前端 builds-view.js 与单元测试共用）

export function normalizeVersion(v) {
  if (v == null) return '0.0.0';
  const s = String(v).trim().replace(/^v/i, '').split(/[+-]/)[0].trim();
  return s || '0.0.0';
}

export function compareSemver(a, b) {
  const parse = (v) => {
    const parts = normalizeVersion(v).split('.');
    return [0, 1, 2].map((i) => {
      const n = Number.parseInt(parts[i], 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSpeed(bps) {
  const n = Number(bps);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${formatBytes(n)}/s`;
}

export function describeUpdatePlan(planMode, downloadBytes) {
  const sizeText = Number(downloadBytes) > 0 ? `约 ${formatBytes(downloadBytes)}` : '';
  if (planMode === 'incremental-core') {
    return sizeText ? `增量更新 · 仅核心 ${sizeText}` : '增量更新 · 仅核心';
  }
  if (planMode === 'incremental-assets') {
    return sizeText ? `增量更新 · 核心 + 素材 ${sizeText}` : '增量更新 · 核心 + 素材';
  }
  if (planMode === 'full') {
    return sizeText ? `完整更新包 · ${sizeText}` : '完整更新包';
  }
  return '';
}

export function shouldHighlightUpdate(state, ignoredVersion = '') {
  if (!state) return false;
  const st = state.status;
  if (st !== 'available' && st !== 'downloading' && st !== 'verifying' && st !== 'extracting' && st !== 'ready') {
    return false;
  }
  if (st === 'available' && ignoredVersion && state.latestVersion) {
    if (normalizeVersion(ignoredVersion) === normalizeVersion(state.latestVersion)) {
      return false;
    }
  }
  return true;
}
