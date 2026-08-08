/**
 * FocusStake — app.js
 * =============================================================================
 * Front-end application logic for the FocusStake demo.
 *
 * This file is intentionally framework-free (vanilla JS) so it is easy to
 * follow during a live hackathon demo.  All blockchain calls are delegated to
 * src/client.js, which currently contains placeholder stubs — swap those stubs
 * for real Midnight SDK calls when you are ready for the real network.
 *
 * ARCHITECTURE OVERVIEW
 * ─────────────────────
 *  app (this file)
 *    │  manages: UI state, timer, reward maths, toast queue
 *    │
 *    └─► client.js  (Midnight SDK wrappers — currently stubs)
 *
 * STATE MODEL
 * ───────────
 *  state.amount         {number}  NIGHT tokens to stake
 *  state.durationDays   {number}  lock duration in days
 *  state.stakeSecret    {string}  hex-encoded 32-byte secret (private)
 *  state.positionId     {number}  auto-incremented position identifier
 *  state.walletAddress  {string|null}
 *  state.walletConnected {boolean}
 *  state.sessionActive  {boolean}  timer is running
 *  state.sessionCompleted {boolean} timer reached zero
 *  state.demoMode       {boolean}  10-second timer for demo purposes
 *  state.totalStaked    {number}  running TVL shown in Pulse Grid
 *  state.positions      {number}  count of active positions
 *  state.sessions       {number}  count of completed sessions
 *  state.rateBps        {number}  annual reward rate in basis points (500 = 5%)
 * =============================================================================
 */

// ─── State ──────────────────────────────────────────────────────────────────

/** Central application state — all UI reads from here. */
const state = {
  amount:           0,
  durationDays:     0,
  stakeSecret:      '',
  positionId:       0,          // increments on each successful stake
  walletAddress:    null,
  walletConnected:  false,
  sessionActive:    false,
  sessionCompleted: false,
  demoMode:         false,
  totalStaked:      0,
  positions:        0,
  sessions:         0,
  rateBps:          500,        // 500 bps = 5.00% APY
};

// ─── Timer internals ────────────────────────────────────────────────────────

/** Duration of a full focus session, in seconds. */
const TIMER_FULL_SECONDS  = 25 * 60;  // 25 minutes
const TIMER_DEMO_SECONDS  = 10;        // 10 seconds for demo mode

/** Timer variables managed by setInterval. */
let timerInterval      = null;
let timerSecondsLeft   = TIMER_FULL_SECONDS;
let timerTotalSeconds  = TIMER_FULL_SECONDS;

/** SVG ring circumference (2π × r=88). Must match CSS custom property. */
const RING_CIRCUMFERENCE = 552.92;

// ─── Initialisation ─────────────────────────────────────────────────────────

/**
 * Called once the DOM is ready.
 * Generates a fresh stakeSecret and wires up the initial UI state.
 */
function init() {
  generateStakeSecret();
  updateRewardEstimate();
  updateTimerDisplay(timerSecondsLeft);
  updateStatCards();
  console.log('[FocusStake] App initialised. State:', state);
}

// Run after DOM is fully parsed.
document.addEventListener('DOMContentLoaded', init);

// ─── Wallet connection ───────────────────────────────────────────────────────

/**
 * Simulates connecting a Midnight wallet.
 * In production this calls client.connectWallet() which opens the
 * Midnight Lace wallet extension and returns a public key.
 */
async function connectWallet() {
  // Show a loading state while "connecting"
  const btn = document.getElementById('btnConnect');
  btn.textContent = 'Connecting…';
  btn.disabled = true;

  try {
    // ── Real SDK call would go here: ──────────────────────────────────────
    // const address = await MidnightClient.connectWallet();
    // ─────────────────────────────────────────────────────────────────────

    // Simulate async wallet handshake (1.2 s)
    await sleep(1200);

    // Generate a plausible-looking demo address
    state.walletAddress   = 'mnx1' + randomHex(4) + '…' + randomHex(4);
    state.walletConnected = true;

    // Update UI
    document.getElementById('walletDisconnected').classList.add('hidden');
    document.getElementById('walletConnected').classList.remove('hidden');
    document.getElementById('walletAddress').textContent = state.walletAddress;

    // Unlock the stake button if inputs are already filled
    checkStakeButtonState();

    showToast('Wallet Connected', `Address: ${state.walletAddress}`, 'success');
  } catch (err) {
    showToast('Connection Failed', err.message || 'Could not connect wallet.', 'error');
  } finally {
    btn.textContent = 'Connect Wallet';
    btn.disabled    = false;
  }
}

/** Disconnect the wallet and reset wallet-dependent UI. */
function disconnectWallet() {
  state.walletAddress   = null;
  state.walletConnected = false;

  document.getElementById('walletConnected').classList.add('hidden');
  document.getElementById('walletDisconnected').classList.remove('hidden');

  // Disable stake button
  document.getElementById('btnStake').disabled = true;

  showToast('Wallet Disconnected', 'You have disconnected your wallet.', 'info');
}

// ─── Input handlers ──────────────────────────────────────────────────────────

/**
 * Called whenever the amount input changes.
 * @param {string} value - Raw input value from the DOM.
 */
function onAmountChange(value) {
  state.amount = Math.max(0, Number(value) || 0);
  updateRewardEstimate();
  checkStakeButtonState();
}

/**
 * Called whenever the duration input changes.
 * @param {string} value - Raw input value from the DOM.
 */
function onDurationChange(value) {
  state.durationDays = Math.max(0, Number(value) || 0);
  updateRewardEstimate();
  checkStakeButtonState();
}

/**
 * Generates a new random 32-byte stake secret and updates the display.
 * The secret is a hex string — in production it would be stored securely
 * by the user (e.g., copied to a password manager).
 */
function regenerateSecret() {
  generateStakeSecret();
  showToast('New Secret Generated', 'Save this secret — you need it to withdraw.', 'warning');
}

/** Internal helper: generate the secret and update state + display. */
function generateStakeSecret() {
  // Generate 32 random bytes → hex string
  const bytes  = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  state.stakeSecret = '0x' + Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');

  const el = document.getElementById('stakeSecretDisplay');
  if (el) el.textContent = state.stakeSecret;
}

// ─── Reward estimation ───────────────────────────────────────────────────────

/**
 * Computes and displays the estimated reward.
 *
 * Formula (matching contracts/staking.compact):
 *   reward = principal × rateBps × days / (10000 × 365)
 *
 * NOTE: This is a simple client-side preview.  The actual on-chain reward is
 * computed by verifyReward() inside the ZK circuit using elapsed seconds,
 * which prevents any manipulation.
 */
function updateRewardEstimate() {
  const { amount, durationDays, rateBps } = state;

  // Compute reward using the same formula as the contract
  const reward = (amount * rateBps * durationDays) / (10000 * 365);
  const total  = amount + reward;

  // Update reward breakdown UI
  setText('rewardPrincipal', `${fmt(amount)} NIGHT`);
  setText('rewardRate',      `${(rateBps / 100).toFixed(2)}% APY`);
  setText('rewardDuration',  `${durationDays} day${durationDays !== 1 ? 's' : ''}`);
  setText('rewardEstimate',  `${fmt(reward)} NIGHT`);
  setText('rewardTotal',     `${fmt(total)} NIGHT`);
}

// ─── Stake flow ──────────────────────────────────────────────────────────────

/**
 * Enables / disables the Stake button based on form validity.
 * Requirements: wallet connected, amount > 0, duration > 0.
 */
function checkStakeButtonState() {
  const valid =
    state.walletConnected &&
    state.amount > 0 &&
    state.durationDays > 0;

  document.getElementById('btnStake').disabled    = !valid;
  document.getElementById('btnStartTimer').disabled = !valid;
}

/**
 * Main stake flow.
 * Simulates the full lifecycle: validation → proof generation → tx submission.
 */
async function stakeTokens() {
  // Guard: must have a session completed to stake (after timer demo, or skip)
  // For the demo we allow staking before the timer to let presenters show the
  // full flow without waiting — the timer then acts as a "session proof".

  const btn = document.getElementById('btnStake');
  btn.disabled    = true;
  btn.textContent = 'Generating proof…';

  try {
    // Step 1 — Simulate proof generation (Midnight's proof server at :6300)
    showToast('Proof Generation', 'Building ZK commitment for your position…', 'info');
    await sleep(1500);

    btn.textContent = 'Submitting transaction…';

    // Step 2 — Simulate tx submission (Midnight node at :9944)
    showToast('Transaction', 'Submitting stake transaction to Midnight node…', 'info');
    await sleep(1200);

    // ── Real SDK call would go here: ──────────────────────────────────────
    // const result = await MidnightClient.stake(
    //   state.positionId,
    //   BigInt(state.amount),
    //   BigInt(state.durationDays * 86400),  // seconds
    //   state.stakeSecret,
    // );
    // ─────────────────────────────────────────────────────────────────────

    // Step 3 — Update local state
    state.positionId   += 1;
    state.totalStaked  += state.amount;
    state.positions    += 1;

    // Enable the timer now that a stake is active
    document.getElementById('btnStartTimer').disabled = false;

    // Pre-fill the withdraw form with current position details
    document.getElementById('withdrawPositionId').value = state.positionId;
    document.getElementById('withdrawSecret').value     = state.stakeSecret;

    updateStatCards();

    showToast(
      'Stake Confirmed! 🎉',
      `Position #${state.positionId} locked: ${fmt(state.amount)} NIGHT for ${state.durationDays} days.`,
      'success',
      6000,
    );

    btn.textContent = '✓ Staked — Start Timer';
  } catch (err) {
    showToast('Stake Failed', err.message || 'Transaction was rejected.', 'error');
    btn.disabled    = false;
    btn.textContent = 'Lock Tokens & Start Session';
  }
}

// ─── Timer ───────────────────────────────────────────────────────────────────

/** Switch between 25-minute and 10-second demo timer. */
function toggleDemoMode(enabled) {
  state.demoMode = enabled;
  // Only allow changing duration if timer is not currently running
  if (!state.sessionActive) {
    timerTotalSeconds  = enabled ? TIMER_DEMO_SECONDS : TIMER_FULL_SECONDS;
    timerSecondsLeft   = timerTotalSeconds;
    updateTimerDisplay(timerSecondsLeft);
    updateRing(timerSecondsLeft, timerTotalSeconds);
  }
  showToast(
    'Demo Mode ' + (enabled ? 'ON ⚡' : 'OFF'),
    enabled ? 'Timer set to 10 seconds.' : 'Timer set to 25 minutes.',
    'info',
  );
}

/** Start the focus countdown timer. */
function startTimer() {
  if (state.sessionActive) return;   // already running

  state.sessionActive   = true;
  state.sessionCompleted = false;

  // Update session badge
  setBadge('sessionBadge', '🟢 Session Active — Keep Focusing!', 'active');

  // Style the ring green while running
  document.getElementById('timerRingProgress').classList.add('running');
  document.getElementById('timerRingProgress').classList.remove('complete');

  document.getElementById('btnStartTimer').disabled = true;
  document.getElementById('btnResetTimer').disabled = false;

  showToast('Focus Session Started', `Timer: ${state.demoMode ? '10 seconds' : '25 minutes'}. Stay focused!`, 'success');

  // Tick every second
  timerInterval = setInterval(timerTick, 1000);
}

/** Called every second by setInterval. */
function timerTick() {
  timerSecondsLeft = Math.max(0, timerSecondsLeft - 1);

  updateTimerDisplay(timerSecondsLeft);
  updateRing(timerSecondsLeft, timerTotalSeconds);

  if (timerSecondsLeft <= 0) {
    onTimerComplete();
  }
}

/** Called when the countdown reaches zero. */
function onTimerComplete() {
  clearInterval(timerInterval);
  timerInterval = null;

  state.sessionActive    = false;
  state.sessionCompleted = true;
  state.sessions         += 1;

  // Switch ring to amber "complete" style
  const ring = document.getElementById('timerRingProgress');
  ring.classList.remove('running');
  ring.classList.add('complete');

  // Show session complete UI
  document.getElementById('sessionComplete').classList.remove('hidden');
  document.getElementById('sessionState').classList.add('hidden');

  setText('timerLabel', 'Complete!');
  updateStatCards();

  showToast(
    'Session Complete! 🏆',
    'You can now withdraw your principal and rewards.',
    'success',
    8000,
  );
}

/** Reset the timer to its initial state. */
function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;

  state.sessionActive    = false;
  state.sessionCompleted = false;

  timerTotalSeconds = state.demoMode ? TIMER_DEMO_SECONDS : TIMER_FULL_SECONDS;
  timerSecondsLeft  = timerTotalSeconds;

  updateTimerDisplay(timerSecondsLeft);
  updateRing(timerSecondsLeft, timerTotalSeconds);

  // Reset ring colour
  const ring = document.getElementById('timerRingProgress');
  ring.classList.remove('running', 'complete');

  // Reset badge
  setBadge('sessionBadge', '🔴 Session Not Started', 'idle');

  // Hide session complete block
  document.getElementById('sessionComplete').classList.add('hidden');
  document.getElementById('sessionState').classList.remove('hidden');
  setText('timerLabel', 'Ready');

  // Re-enable start button if stake is active
  document.getElementById('btnStartTimer').disabled = (state.positions === 0);
}

/**
 * Called when the user clicks "Claim Rewards →" after the session completes.
 * Scrolls down to the withdraw panel and pre-fills it.
 */
function completeSession() {
  // Scroll the withdraw panel into view
  const panel = document.getElementById('withdrawPanel');
  if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

  showToast('Ready to Withdraw', 'Fill in your Position ID and Secret below.', 'info');
}

/** Updates the MM:SS display inside the ring. */
function updateTimerDisplay(secondsLeft) {
  const mins = Math.floor(secondsLeft / 60).toString().padStart(2, '0');
  const secs = (secondsLeft % 60).toString().padStart(2, '0');
  setText('timerDisplay', `${mins}:${secs}`);
}

/**
 * Updates the SVG ring progress arc.
 * stroke-dashoffset = circumference × (1 - progress)
 * @param {number} left    - Seconds remaining.
 * @param {number} total   - Total seconds in this session.
 */
function updateRing(left, total) {
  const progress = total > 0 ? left / total : 0;
  const offset   = RING_CIRCUMFERENCE * (1 - progress);
  const ring     = document.getElementById('timerRingProgress');
  if (ring) ring.style.strokeDashoffset = offset;
}

// ─── Withdraw flow ───────────────────────────────────────────────────────────

/**
 * Simulates the private withdrawal flow.
 *
 * In production this calls client.withdraw() which:
 *  1. Reads positionId + secret from the form.
 *  2. Computes rewardQuotient + rewardRemainder.
 *  3. Submits a ZK proof to the Midnight proof server (:6300).
 *  4. Sends the transaction to the Midnight node (:9944).
 */
async function withdrawTokens() {
  const positionId = Number(document.getElementById('withdrawPositionId').value);
  const secret     = document.getElementById('withdrawSecret').value.trim();

  // Basic validation
  if (!positionId || positionId <= 0) {
    showToast('Invalid Input', 'Please enter a valid Position ID.', 'error');
    return;
  }
  if (!secret || !secret.startsWith('0x')) {
    showToast('Invalid Secret', 'Please enter your 0x-prefixed stake secret.', 'error');
    return;
  }

  const btn = document.getElementById('btnWithdraw');
  btn.disabled    = true;
  btn.textContent = 'Verifying…';

  try {
    // ── Step 1: Lock period check ────────────────────────────────────────
    await sleep(600);
    setStatusBadge('badgeLockElapsed', state.sessionCompleted ? 'ok' : 'fail',
      state.sessionCompleted ? '✓ Elapsed' : '✗ Locked');

    if (!state.sessionCompleted) {
      showToast('Still Locked', 'Complete your focus session first.', 'warning');
      btn.disabled    = false;
      btn.textContent = 'Withdraw Principal + Rewards';
      return;
    }

    // ── Step 2: ZK ownership proof ───────────────────────────────────────
    btn.textContent = 'Building ZK proof…';
    showToast('ZK Proof', 'Re-deriving position commitment from your secret…', 'info');
    await sleep(1800);

    // Check that the secret matches the one stored for this demo session
    const secretMatches = secret === state.stakeSecret;
    setStatusBadge('badgeOwnership', secretMatches ? 'ok' : 'fail',
      secretMatches ? '✓ Verified' : '✗ Failed');

    if (!secretMatches) {
      showToast('Proof Failed', 'Secret does not match the committed stake.', 'error');
      btn.disabled    = false;
      btn.textContent = 'Withdraw Principal + Rewards';
      return;
    }

    // ── Step 3: Balance check ────────────────────────────────────────────
    const { amount, durationDays, rateBps } = state;
    const reward = (amount * rateBps * durationDays) / (10000 * 365);
    const payout = amount + reward;

    const hasBalance = state.totalStaked >= payout;
    setStatusBadge('badgeBalance', hasBalance ? 'ok' : 'fail',
      hasBalance ? '✓ Sufficient' : '✗ Insufficient');

    if (!hasBalance) {
      showToast('Insufficient Balance', 'Contract does not hold enough NIGHT.', 'error');
      btn.disabled    = false;
      btn.textContent = 'Withdraw Principal + Rewards';
      return;
    }

    // ── Step 4: Submit transaction ───────────────────────────────────────
    btn.textContent = 'Submitting…';
    showToast('Withdrawal TX', 'Submitting withdrawal transaction…', 'info');
    await sleep(1400);

    // ── Real SDK call would go here: ──────────────────────────────────────
    // const result = await MidnightClient.withdraw(
    //   positionId,
    //   BigInt(amount),
    //   rewardQuotient,
    //   rewardRemainder,
    //   secret,
    // );
    // ─────────────────────────────────────────────────────────────────────

    // Update local state
    state.totalStaked  = Math.max(0, state.totalStaked - payout);
    state.positions    = Math.max(0, state.positions - 1);

    updateStatCards();

    showToast(
      'Withdrawal Successful! 💰',
      `Received ${fmt(payout)} NIGHT (${fmt(amount)} principal + ${fmt(reward)} reward).`,
      'success',
      8000,
    );

    btn.textContent = '✓ Withdrawn';
    // Reset withdraw form
    document.getElementById('withdrawPositionId').value = '';
    document.getElementById('withdrawSecret').value     = '';

  } catch (err) {
    showToast('Withdrawal Failed', err.message || 'Unknown error.', 'error');
    btn.disabled    = false;
    btn.textContent = 'Withdraw Principal + Rewards';
  }
}

// ─── Pulse Grid stats ────────────────────────────────────────────────────────

/** Refreshes the four stat cards from current state. */
function updateStatCards() {
  setText('statTotalStaked', `${fmt(state.totalStaked)} NIGHT`);
  setText('statRewardRate',  `${(state.rateBps / 100).toFixed(2)}%`);
  setText('statPositions',   String(state.positions));
  setText('statSessions',    String(state.sessions));
}

// ─── Toast notifications ─────────────────────────────────────────────────────

/**
 * Displays a non-blocking toast notification.
 * @param {string} title     - Bold heading.
 * @param {string} message   - Supporting detail text.
 * @param {'success'|'error'|'info'|'warning'} type
 * @param {number} [duration=4000] - Auto-dismiss delay in ms.
 */
function showToast(title, message, type = 'info', duration = 4000) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  // Icon map
  const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };

  // Build toast element
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', 'alert');
  toast.innerHTML = `
    <span class="toast__icon">${icons[type] || 'ℹ️'}</span>
    <div class="toast__body">
      <div class="toast__title">${escapeHtml(title)}</div>
      <div class="toast__message">${escapeHtml(message)}</div>
    </div>
  `;

  container.appendChild(toast);

  // Auto-dismiss
  setTimeout(() => dismissToast(toast), duration);
}

/** Animate out and remove a toast element. */
function dismissToast(toast) {
  toast.classList.add('toast-out');
  // Remove from DOM after the CSS animation completes (0.3 s)
  setTimeout(() => toast.remove(), 350);
}

// ─── Utilities ───────────────────────────────────────────────────────────────

/** Sets the textContent of an element by id. */
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

/**
 * Updates the session badge text and modifier class.
 * @param {string} id
 * @param {string} text
 * @param {'idle'|'active'|'complete'} modifier
 */
function setBadge(id, text, modifier) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className   = `session-badge session-badge--${modifier}`;
}

/**
 * Updates a withdraw-status badge by id.
 * @param {string} id
 * @param {'ok'|'fail'|''} variant
 * @param {string} text
 */
function setStatusBadge(id, variant, text) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className   = `status-badge${variant ? ' status-badge--' + variant : ''}`;
}

/**
 * Formats a number to a maximum of 4 significant decimal places.
 * e.g. 3.14159 → "3.1416", 100 → "100"
 * @param {number} n
 * @returns {string}
 */
function fmt(n) {
  if (!isFinite(n) || isNaN(n)) return '0';
  // Show up to 4 decimal places, stripping trailing zeros
  return parseFloat(n.toFixed(4)).toString();
}

/**
 * Returns a random lowercase hex string of the given byte length.
 * @param {number} bytes
 * @returns {string}
 */
function randomHex(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Async sleep helper.
 * @param {number} ms - Milliseconds to wait.
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Escapes HTML special characters to prevent XSS in toast content.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#039;');
}

// ─── Public API ──────────────────────────────────────────────────────────────
// Expose functions under a single `app` namespace so inline onclick handlers
// in index.html can call them cleanly (e.g., onclick="app.connectWallet()").

window.app = {
  // Wallet
  connectWallet,
  disconnectWallet,
  // Inputs
  onAmountChange,
  onDurationChange,
  regenerateSecret,
  // Stake
  stakeTokens,
  // Timer
  startTimer,
  resetTimer,
  toggleDemoMode,
  completeSession,
  // Withdraw
  withdrawTokens,
};
