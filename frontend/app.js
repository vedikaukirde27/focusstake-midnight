/**
 * FocusStake — frontend/app.js
 * =============================================================================
 * Front-end application logic for the FocusStake demo (Vite bundle entry).
 *
 * This is the vanilla-JS UI layer. All blockchain calls are delegated to
 * src/client.js, which wraps the real Midnight SDK (@midnight-ntwrk/midnight-js).
 *
 * ARCHITECTURE OVERVIEW
 * ─────────────────────
 *  app (this file)
 *    │  manages: UI state, timer, reward maths, toast queue
 *    │
 *    └─► client.js  (Midnight SDK wrappers — real network calls)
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
 *  state.totalStaked    {number}  on-chain TVL shown in Pulse Grid
 *  state.positions      {number}  on-chain count of active positions
 *  state.sessions       {number}  count of completed sessions
 *  state.rateBps        {number}  annual reward rate in basis points (500 = 5%)
 * =============================================================================
 */

import { MidnightClient } from '../src/client.js';
const deployContract = MidnightClient.deployContract;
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
 * Seeds the Pulse Grid with real on-chain stats and wires up the UI.
 */
function init() {
  updateRewardEstimate();
  updateTimerDisplay(timerSecondsLeft);
  updateStatCards();
  refreshStats();
  console.log('[FocusStake] App initialised. State:', state);
}

// Run after DOM is fully parsed.
document.addEventListener('DOMContentLoaded', init);

// ─── On-chain stats ──────────────────────────────────────────────────────────

/** Pulls the current public ledger state into the Pulse Grid. */
async function refreshStats() {
  try {
    const s = await MidnightClient.queryContractState();
    state.totalStaked = Number(s.totalStaked);
    state.rateBps     = s.rewardRateBps;
    state.positions   = s.positionCount;
    updateStatCards();
  } catch (err) {
    // Indexer may be unreachable before connect — keep default zeros.
    console.warn('[FocusStake] Could not refresh on-chain stats:', err.message);
  }
}

// ─── Wallet connection ───────────────────────────────────────────────────────

/**
 * Connects the Midnight Lace wallet and joins the deployed FocusStake contract.
 */
async function connectWallet() {
  const btn = document.getElementById('btnConnect');
  btn.textContent = 'Connecting…';
  btn.disabled    = true;

  try {
    const { address } = await MidnightClient.connectWallet();

    state.walletAddress   = address;
    state.walletConnected = true;
    state.stakeSecret     = MidnightClient.getStakeSecret();

    document.getElementById('walletDisconnected').classList.add('hidden');
    document.getElementById('walletConnected').classList.remove('hidden');
    document.getElementById('walletAddress').textContent = address;

    const secretEl = document.getElementById('stakeSecretDisplay');
    if (secretEl) secretEl.textContent = state.stakeSecret;

    checkStakeButtonState();
    await refreshStats();

    const proofServerUp = await MidnightClient.checkProofServerStatus();
    showToast('Wallet Connected', `Address: ${address}`, 'success');
    if (!proofServerUp) {
      showToast(
        'Proof Server Unreachable',
        'ZK proofs need the proof server at localhost:6300. Start it, then reload.',
        'warning',
        8000,
      );
    }
  } catch (err) {
    showToast('Connection Failed', err.message || 'Could not connect wallet.', 'error', 8000);
  } finally {
    btn.textContent = 'Connect Wallet';
    btn.disabled    = false;
  }
}

/** Disconnects the wallet and resets wallet-dependent UI. */
async function disconnectWallet() {
  await MidnightClient.disconnectWallet();

  state.walletAddress   = null;
  state.walletConnected = false;

  document.getElementById('walletConnected').classList.add('hidden');
  document.getElementById('walletDisconnected').classList.remove('hidden');

  // Disable stake + timer buttons
  document.getElementById('btnStake').disabled      = true;
  document.getElementById('btnStartTimer').disabled = true;

  showToast('Wallet Disconnected', 'You have disconnected your wallet.', 'info');
}

// ─── Input handlers ──────────────────────────────────────────────────────────

/** Called whenever the amount input changes. */
function onAmountChange(value) {
  state.amount = Math.max(0, Number(value) || 0);
  updateRewardEstimate();
  checkStakeButtonState();
}

/** Called whenever the duration input changes. */
function onDurationChange(value) {
  state.durationDays = Math.max(0, Number(value) || 0);
  updateRewardEstimate();
  checkStakeButtonState();
}

/**
 * Regenerates the stake secret (also updates the contract private state).
 * Warns first: regenerating orphans any existing positions, so the old
 * secret must be kept to withdraw them.
 */
async function regenerateSecret() {
  try {
    if (state.positions > 0) {
      showToast(
        'Positions Active',
        'Regenerating the secret orphans existing positions — keep the old secret to withdraw them.',
        'warning',
        8000,
      );
    }
    state.stakeSecret = await MidnightClient.regenerateStakeSecret();
    const el = document.getElementById('stakeSecretDisplay');
    if (el) el.textContent = state.stakeSecret;
    showToast('New Secret Generated', 'Save this secret — you need it to withdraw.', 'warning');
  } catch (err) {
    showToast('Error', err.message || 'Could not regenerate secret.', 'error');
  }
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

  document.getElementById('btnStake').disabled       = !valid;
  document.getElementById('btnStartTimer').disabled  = !valid;
}

/**
 * Main stake flow — calls the real `stake` circuit via the Midnight SDK,
 * generating a ZK proof (proof server :6300) and submitting the transaction.
 */
async function stakeTokens() {
  const btn = document.getElementById('btnStake');
  btn.disabled    = true;
  btn.textContent = 'Generating proof…';

  try {
    showToast('Proof Generation', 'Building ZK commitment for your position…', 'info');

    const result = await MidnightClient.stake({
      positionId:      state.positionId + 1,
      principal:       BigInt(state.amount),
      durationSeconds: BigInt(state.durationDays * 86400),
      stakeSecret:     state.stakeSecret,
    });

    btn.textContent = 'Submitting transaction…';

    // Update local state from the on-chain result
    state.positionId   += 1;
    state.totalStaked   = Number(result.newTotalStaked);

    // Enable the timer now that a stake is active
    document.getElementById('btnStartTimer').disabled = false;

    // Pre-fill the withdraw form with current position details
    document.getElementById('withdrawPositionId').value    = state.positionId;
    document.getElementById('withdrawPrincipal').value     = state.amount;
    document.getElementById('withdrawSecret').value        = state.stakeSecret;

    await refreshStats();

    showToast(
      'Stake Confirmed! 🎉',
      `Position #${state.positionId} locked: ${fmt(state.amount)} NIGHT for ${state.durationDays} days.`,
      'success',
      6000,
    );

    btn.textContent = '✓ Staked — Start Timer';
  } catch (err) {
    showToast('Stake Failed', err.message || 'Transaction was rejected.', 'error', 8000);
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

  state.sessionActive    = true;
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

  showToast('Ready to Withdraw', 'Fill in your Position ID, Principal and Secret below.', 'info');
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
 */
function updateRing(left, total) {
  const progress = total > 0 ? left / total : 0;
  const offset   = RING_CIRCUMFERENCE * (1 - progress);
  const ring     = document.getElementById('timerRingProgress');
  if (ring) ring.style.strokeDashoffset = offset;
}

// ─── Withdraw flow ───────────────────────────────────────────────────────────

/**
 * Private withdrawal flow backed by the real `withdraw` circuit:
 *  1. Reads position ID + principal + secret from the form.
 *  2. Recomputes the on-chain commitment to check lock period + ownership.
 *  3. Submits a ZK proof (proof server :6300).
 *  4. Sends the transaction to the Midnight node.
 */
async function withdrawTokens() {
  const positionId = Number(document.getElementById('withdrawPositionId').value);
  const principal  = BigInt(Number(document.getElementById('withdrawPrincipal').value) || 0);
  const secret     = document.getElementById('withdrawSecret').value.trim();

  // Basic validation
  if (!positionId || positionId <= 0) {
    showToast('Invalid Input', 'Please enter a valid Position ID.', 'error');
    return;
  }
  if (principal <= 0n) {
    showToast('Invalid Input', 'Please enter the principal you staked.', 'error');
    return;
  }
  if (!secret) {
    showToast('Invalid Input', 'Please enter your stake secret.', 'error');
    return;
  }

  const btn = document.getElementById('btnWithdraw');
  btn.disabled    = true;
  btn.textContent = 'Verifying…';

  try {
    // ── Step 1: Lock period check (real on-chain position) ────────────────
    setStatusBadge('badgeLockElapsed', '', 'Checking…');
    setStatusBadge('badgeOwnership',   '', 'Pending');
    setStatusBadge('badgeBalance',     '', 'Pending');

    const pos  = await MidnightClient.getPosition({ positionId, stakeSecret: secret });
    const now  = Math.floor(Date.now() / 1000);
    const lockElapsed = pos !== null && now >= Number(pos.startTime) + Number(pos.duration);

    setStatusBadge('badgeLockElapsed', lockElapsed ? 'ok' : 'fail',
      lockElapsed ? '✓ Elapsed' : '✗ Locked');

    if (!lockElapsed) {
      showToast('Still Locked', 'The on-chain lock period has not elapsed yet.', 'warning');
      btn.disabled    = false;
      btn.textContent = 'Withdraw Principal + Rewards';
      return;
    }

    // ── Step 2: Ownership proof (secret recomputes the commitment) ────────
    setStatusBadge('badgeOwnership', pos ? 'ok' : 'fail',
      pos ? '✓ Commitment matches' : '✗ No position');

    if (!pos) {
      showToast('Proof Failed', 'Secret does not match any committed stake.', 'error');
      btn.disabled    = false;
      btn.textContent = 'Withdraw Principal + Rewards';
      return;
    }

    // ── Step 3: Build + submit the real ZK withdrawal ─────────────────────
    btn.textContent = 'Building ZK proof…';
    showToast('ZK Proof', 'Re-deriving position commitment from your secret…', 'info');

    const result = await MidnightClient.withdraw({
      positionId,
      principal,
      stakeSecret: secret,
    });

    // ── Step 4: On-chain inclusion confirmed ──────────────────────────────
    setStatusBadge('badgeBalance', 'ok', '✓ Verified on-chain');

    const reward = result.payout - principal;
    await refreshStats();

    showToast(
      'Withdrawal Successful! 💰',
      `Received ${fmt(Number(result.payout))} NIGHT (${fmt(Number(principal))} principal + ${fmt(Number(reward))} reward).`,
      'success',
      8000,
    );

    btn.textContent = '✓ Withdrawn';
    // Reset withdraw form
    document.getElementById('withdrawPositionId').value = '';
    document.getElementById('withdrawPrincipal').value  = '';
    document.getElementById('withdrawSecret').value     = '';

  } catch (err) {
    setStatusBadge('badgeBalance', 'fail', '✗ Failed');
    showToast('Withdrawal Failed', err.message || 'Unknown error.', 'error', 8000);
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
 * @param {'ok'|'fail'|''} variant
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
 */
function fmt(n) {
  if (!isFinite(n) || isNaN(n)) return '0';
  // Show up to 4 decimal places, stripping trailing zeros
  return parseFloat(n.toFixed(4)).toString();
}

/**
 * Escapes HTML special characters to prevent XSS in toast content.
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
  deployContract,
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
