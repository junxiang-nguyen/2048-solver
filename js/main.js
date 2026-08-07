import { createBoard, clearBoard, setCell, applyMove, cloneBoard } from "./board.js";
import { renderBoard } from "./ui.js";
import { analyzeBestMove } from "./ai.js";

const MIN_DIM = 2;
const MAX_DIM = 8;
const MAX_HISTORY = 50;

const state = {
  rows: 4,
  cols: 4,
  selectedTileValue: 2,
  searchDepth: 3,
  board: createBoard(4, 4),
  phase: "edit",
  placedTileThisTurn: false,
  lastMoveScore: 0,
  totalScore: 0,
  analysis: null,
  isThinking: false,
  history: []
};

const rowsInput = document.getElementById("rowsInput");
const colsInput = document.getElementById("colsInput");
const tileValueInput = document.getElementById("tileValueInput");
const depthInput = document.getElementById("depthInput");
const resizeBtn = document.getElementById("resizeBtn");
const clearBtn = document.getElementById("clearBtn");
const analyzeBtn = document.getElementById("analyzeBtn");
const undoBtn = document.getElementById("undoBtn");

const moveUpBtn = document.getElementById("moveUpBtn");
const moveLeftBtn = document.getElementById("moveLeftBtn");
const moveRightBtn = document.getElementById("moveRightBtn");
const moveDownBtn = document.getElementById("moveDownBtn");
const moveButtons = {
  up: moveUpBtn,
  left: moveLeftBtn,
  right: moveRightBtn,
  down: moveDownBtn
};
const confirmBtn = document.getElementById("confirmBtn");

const phaseText = document.getElementById("phaseText");
const statusText = document.getElementById("statusText");
const scoreText = document.getElementById("scoreText");
const totalScoreText = document.getElementById("totalScoreText");
const bestMoveText = document.getElementById("bestMoveText");
const reasonText = document.getElementById("reasonText");

function snapshotState() {
  return {
    board: cloneBoard(state.board),
    phase: state.phase,
    placedTileThisTurn: state.placedTileThisTurn,
    lastMoveScore: state.lastMoveScore,
    totalScore: state.totalScore
  };
}

function pushHistory() {
  state.history.push(snapshotState());
  if (state.history.length > MAX_HISTORY) {
    state.history.shift();
  }
}

function handleUndo() {
  if (state.history.length === 0) return;

  const previous = state.history.pop();
  state.board = previous.board;
  state.phase = previous.phase;
  state.placedTileThisTurn = previous.placedTileThisTurn;
  state.lastMoveScore = previous.lastMoveScore;
  state.totalScore = previous.totalScore;
  state.analysis = null;
  statusText.textContent = "Undid the last action.";
  refresh();
}

function refresh() {
  renderBoard(state, handleCellClick);
  phaseText.textContent = state.phase;
  scoreText.textContent = state.lastMoveScore;
  totalScoreText.textContent = state.totalScore;

  if (state.isThinking) {
    statusText.textContent = "Thinking...";
  } else if (state.phase === "edit") {
    statusText.textContent = "Edit the board, analyze it, or make a swipe.";
  } else if (state.phase === "afterMove") {
    statusText.textContent = "Place exactly one new tile on an empty cell.";
  } else if (state.phase === "readyToAnalyze") {
    statusText.textContent = "New tile placed. Click Confirm New Tile, then analyze again.";
  }

  confirmBtn.disabled = state.phase !== "readyToAnalyze";
  undoBtn.disabled = state.history.length === 0 || state.isThinking;
  analyzeBtn.disabled = state.isThinking || state.phase !== "edit";

  for (const direction of Object.keys(moveButtons)) {
    moveButtons[direction].classList.remove("suggested");
    moveButtons[direction].disabled = state.phase !== "edit" || state.isThinking;
  }

  if (!state.analysis) {
    bestMoveText.textContent = state.isThinking ? "Analyzing..." : "Not analyzed yet.";
    reasonText.textContent = state.isThinking
      ? "Running the search, this can take a moment on larger boards."
      : "The program has not evaluated the current board yet.";
  } else if (!state.analysis.bestMove) {
    bestMoveText.textContent = "No valid move";
    reasonText.textContent = state.analysis.message;
  } else {
    bestMoveText.textContent = state.analysis.message;
    moveButtons[state.analysis.bestMove].classList.add("suggested");

    const e = state.analysis.bestEvaluation;
    const wp = state.analysis.bestWorstPlacement;

    if (wp) {
      reasonText.textContent =
        `Depth ${state.analysis.depth}. Empty cells: ${e.emptyCells}, ` +
        `monotonicity: ${e.monotonicity.toFixed(2)}, ` +
        `smoothness: ${e.smoothness.toFixed(2)}, ` +
        `max tile: ${e.maxTile}, corner tile: ${e.cornerMax}. ` +
        `Worst expected reply: place ${wp.value} at row ${wp.row + 1}, col ${wp.col + 1}.`;
    } else {
      reasonText.textContent =
        `Depth ${state.analysis.depth}. Empty cells: ${e.emptyCells}, ` +
        `monotonicity: ${e.monotonicity.toFixed(2)}, ` +
        `smoothness: ${e.smoothness.toFixed(2)}, ` +
        `max tile: ${e.maxTile}, corner tile: ${e.cornerMax}.`;
    }
  }
}

function handleCellClick(row, col) {
  if (state.isThinking) return;
  const currentValue = state.board[row][col];

  if (state.phase === "afterMove" && !state.placedTileThisTurn) {
    if (currentValue !== 0) {
      statusText.textContent = "You can only place the new tile on an empty cell.";
      return;
    }

    pushHistory();
    state.board = setCell(state.board, row, col, state.selectedTileValue);
    state.placedTileThisTurn = true;
    state.phase = "readyToAnalyze";
    state.analysis = null;
    refresh();
    return;
  }

  if (state.phase === "edit") {
    pushHistory();
    state.board = setCell(state.board, row, col, state.selectedTileValue);
    state.analysis = null;
    refresh();
    return;
  }
}

function handleMove(direction) {
  if (state.isThinking) return;

  if (state.phase !== "edit") {
    statusText.textContent = "You must finish the current turn before making another move.";
    return;
  }

  const result = applyMove(state.board, direction);

  if (!result.moved) {
    state.lastMoveScore = 0;
    statusText.textContent = `Move ${direction} changed nothing. Try another direction.`;
    refresh();
    return;
  }

  pushHistory();
  state.board = result.board;
  state.lastMoveScore = result.scoreGained;
  state.totalScore += result.scoreGained;
  state.phase = "afterMove";
  state.placedTileThisTurn = false;
  state.analysis = null;
  refresh();
}

function handleAnalyze() {
  if (state.isThinking) return;

  if (state.phase !== "edit") {
    statusText.textContent = "Finish the current turn before analyzing again.";
    return;
  }

  state.isThinking = true;
  state.analysis = null;
  refresh();

  // Deferred so the "Thinking..." status paints before the (possibly slow) search runs.
  setTimeout(() => {
    state.analysis = analyzeBestMove(state.board, state.searchDepth);
    state.isThinking = false;
    refresh();
  }, 0);
}

tileValueInput.addEventListener("change", () => {
  state.selectedTileValue = Number(tileValueInput.value);
});

depthInput.addEventListener("change", () => {
  state.searchDepth = Number(depthInput.value);
});

function clampDimension(value) {
  if (Number.isNaN(value)) return MIN_DIM;
  return Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(value)));
}

resizeBtn.addEventListener("click", () => {
  const rows = clampDimension(Number(rowsInput.value));
  const cols = clampDimension(Number(colsInput.value));
  rowsInput.value = rows;
  colsInput.value = cols;

  state.rows = rows;
  state.cols = cols;
  state.board = createBoard(rows, cols);
  state.phase = "edit";
  state.placedTileThisTurn = false;
  state.lastMoveScore = 0;
  state.totalScore = 0;
  state.analysis = null;
  state.history = [];
  refresh();
});

clearBtn.addEventListener("click", () => {
  state.board = clearBoard(state.board);
  state.phase = "edit";
  state.placedTileThisTurn = false;
  state.lastMoveScore = 0;
  state.totalScore = 0;
  state.analysis = null;
  state.history = [];
  refresh();
});

analyzeBtn.addEventListener("click", handleAnalyze);
undoBtn.addEventListener("click", handleUndo);

moveUpBtn.addEventListener("click", () => handleMove("up"));
moveLeftBtn.addEventListener("click", () => handleMove("left"));
moveRightBtn.addEventListener("click", () => handleMove("right"));
moveDownBtn.addEventListener("click", () => handleMove("down"));

confirmBtn.addEventListener("click", () => {
  if (state.phase !== "readyToAnalyze") return;

  state.phase = "edit";
  state.placedTileThisTurn = false;
  state.analysis = null;
  statusText.textContent = "Board confirmed. Now analyze the new board.";
  refresh();
});

window.addEventListener("keydown", (event) => {
  if (state.phase !== "edit" || state.isThinking) return;

  if (event.key === "ArrowUp") handleMove("up");
  if (event.key === "ArrowLeft") handleMove("left");
  if (event.key === "ArrowRight") handleMove("right");
  if (event.key === "ArrowDown") handleMove("down");
});

const boardEl = document.getElementById("board");
let touchStartX = 0;
let touchStartY = 0;

boardEl.addEventListener("touchstart", (event) => {
  const touch = event.changedTouches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
}, { passive: true });

boardEl.addEventListener("touchend", (event) => {
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;
  const SWIPE_THRESHOLD = 24;

  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;

  if (Math.abs(dx) > Math.abs(dy)) {
    handleMove(dx > 0 ? "right" : "left");
  } else {
    handleMove(dy > 0 ? "down" : "up");
  }
}, { passive: true });

refresh();