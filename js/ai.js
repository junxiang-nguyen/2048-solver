import { applyMove, setCell } from "./board.js";

const DIRECTIONS = ["up", "left", "right", "down"];
const transpositionTable = new Map();
const MAX_TRANSPOSITION_TABLE_SIZE = 50000;

// Improved heuristic weights (tuned for better 2048 success rate)
const WEIGHTS = {
  emptyCells: 280,
  legalMoves: 180,
  potentialMerges: 60,
  monotonicity: 22,
  smoothness: 8,
  maxTile: 18,
  cornerWeight: 28,
  snakePattern: 35,
  dangerPenalty: 450
};

function boardToKey(board, depth, nodeType, allowedTileValues) {
  const boardKey = board.map(row => row.join(",")).join("|");
  const tileKey = allowedTileValues.join(",");
  return `${nodeType}:${depth}:${tileKey}:${boardKey}`;
}

function countEmptyCells(board) {
  let count = 0;
  for (const row of board) {
    for (const value of row) {
      if (value === 0) count++;
    }
  }
  return count;
}

function getEmptyCells(board) {
  const cells = [];
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[0].length; c++) {
      if (board[r][c] === 0) {
        cells.push({ row: r, col: c });
      }
    }
  }
  return cells;
}

function countLegalMoves(board) {
  let count = 0;
  for (const direction of DIRECTIONS) {
    const result = applyMove(board, direction);
    if (result.moved) count++;
  }
  return count;
}

function countPotentialMerges(board) {
  let merges = 0;
  const rows = board.length;
  const cols = board[0].length;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = board[r][c];
      if (value === 0) continue;

      if (c + 1 < cols && board[r][c + 1] === value) merges++;
      if (r + 1 < rows && board[r + 1][c] === value) merges++;
    }
  }

  return merges;
}

function calculateSmoothness(board) {
  let penalty = 0;
  const rows = board.length;
  const cols = board[0].length;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = board[r][c];
      if (value === 0) continue;

      if (c + 1 < cols && board[r][c + 1] !== 0) {
        penalty += Math.abs(Math.log2(value) - Math.log2(board[r][c + 1]));
      }

      if (r + 1 < rows && board[r + 1][c] !== 0) {
        penalty += Math.abs(Math.log2(value) - Math.log2(board[r + 1][c]));
      }
    }
  }

  return -penalty;
}

// Improved monotonicity calculation with snake pattern preference
function calculateMonotonicity(board) {
  let score = 0;
  const rows = board.length;
  const cols = board[0].length;

  // Check all four monotonic directions and take the best
  const directions = [
    { dr: 0, dc: 1 },   // left to right
    { dr: 0, dc: -1 },  // right to left
    { dr: 1, dc: 0 },   // top to bottom
    { dr: -1, dc: 0 }   // bottom to top
  ];

  for (const dir of directions) {
    let lineScore = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = board[r][c] === 0 ? 0 : Math.log2(board[r][c]);
        const nr = r + dir.dr;
        const nc = c + dir.dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          const b = board[nr][nc] === 0 ? 0 : Math.log2(board[nr][nc]);
          if (a > b) lineScore += a - b;
        }
      }
    }
    score = Math.max(score, lineScore);
  }

  return score;
}

// Snake pattern scoring (encourages tiles to follow a snake path)
function calculateSnakePattern(board) {
  const rows = board.length;
  const cols = board[0].length;
  let score = 0;
  
  // Create snake pattern weights (highest weight at corner, decreasing along snake path)
  const snakeWeights = [];
  for (let r = 0; r < rows; r++) {
    snakeWeights[r] = [];
    for (let c = 0; c < cols; c++) {
      // Snake pattern: alternate direction each row
      const index = r % 2 === 0 ? r * cols + c : r * cols + (cols - 1 - c);
      snakeWeights[r][c] = Math.pow(0.7, index);
    }
  }
  
  // Score based on how well tiles align with snake pattern
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (board[r][c] !== 0) {
        score += Math.log2(board[r][c]) * snakeWeights[r][c];
      }
    }
  }
  
  return score;
}

function getMaxTile(board) {
  let max = 0;
  let maxPos = { r: 0, c: 0 };
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[0].length; c++) {
      if (board[r][c] > max) {
        max = board[r][c];
        maxPos = { r, c };
      }
    }
  }
  return { value: max, ...maxPos };
}

function cornerWeight(board) {
  const rows = board.length;
  const cols = board[0].length;
  const corners = [
    board[0][0],
    board[0][cols - 1],
    board[rows - 1][0],
    board[rows - 1][cols - 1]
  ];
  return Math.max(...corners);
}

// Detect dangerous situations where high tiles might get trapped
function calculateDanger(board) {
  const rows = board.length;
  const cols = board[0].length;
  let danger = 0;
  
  const maxTileInfo = getMaxTile(board);
  const maxTile = maxTileInfo.value;
  
  if (maxTile < 8) return 0;
  
  const maxR = maxTileInfo.r;
  const maxC = maxTileInfo.c;
  
  // Check if max tile is not in a corner (dangerous)
  const isInCorner = 
    (maxR === 0 && maxC === 0) ||
    (maxR === 0 && maxC === cols - 1) ||
    (maxR === rows - 1 && maxC === 0) ||
    (maxR === rows - 1 && maxC === cols - 1);
  
  if (!isInCorner && maxTile >= 128) {
    danger += 200;
  }
  
  // Check if max tile has few neighbors (trapped)
  let mergeableNeighbors = 0;
  const directions = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const [dr, dc] of directions) {
    const nr = maxR + dr;
    const nc = maxC + dc;
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      const neighbor = board[nr][nc];
      if (neighbor === maxTile || neighbor === maxTile / 2) {
        mergeableNeighbors++;
      }
    }
  }
  
  if (mergeableNeighbors === 0 && maxTile >= 64) {
    danger += 150;
  }
  
  // Penalty for having high tiles surrounded by much smaller tiles
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = board[r][c];
      if (value < 32) continue;
      
      for (const [dr, dc] of directions) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          const neighbor = board[nr][nc];
          if (neighbor !== 0 && neighbor < value / 4) {
            danger += 20;
          }
        }
      }
    }
  }
  
  return danger;
}

export function evaluateBoard(board) {
  const emptyCells = countEmptyCells(board);
  const legalMoves = countLegalMoves(board);
  const potentialMerges = countPotentialMerges(board);
  const smoothness = calculateSmoothness(board);
  const monotonicity = calculateMonotonicity(board);
  const snakePattern = calculateSnakePattern(board);
  const maxTileInfo = getMaxTile(board);
  const maxTile = maxTileInfo.value;
  const cornerMax = cornerWeight(board);
  const danger = calculateDanger(board);

  let totalScore =
    emptyCells * WEIGHTS.emptyCells +
    legalMoves * WEIGHTS.legalMoves +
    potentialMerges * WEIGHTS.potentialMerges +
    monotonicity * WEIGHTS.monotonicity +
    smoothness * WEIGHTS.smoothness +
    Math.log2(maxTile || 1) * WEIGHTS.maxTile +
    Math.log2(cornerMax || 1) * WEIGHTS.cornerWeight +
    snakePattern * WEIGHTS.snakePattern -
    danger * WEIGHTS.dangerPenalty;

  // Critical situation penalties
  if (emptyCells <= 2) totalScore -= 500;
  if (emptyCells <= 1) totalScore -= 900;
  if (legalMoves <= 1) totalScore -= 1200;
  if (legalMoves === 0) totalScore -= 10000;

  return {
    totalScore,
    emptyCells,
    legalMoves,
    potentialMerges,
    smoothness,
    monotonicity,
    maxTile,
    cornerMax,
    snakePattern,
    danger
  };
}

function minimizePlacement(board, depth, allowedTileValues) {
  const key = boardToKey(board, depth, "min", allowedTileValues);
  if (transpositionTable.has(key)) {
    return transpositionTable.get(key);
  }

  // Clear transposition table if it gets too large to prevent memory issues
  if (transpositionTable.size > MAX_TRANSPOSITION_TABLE_SIZE) {
    transpositionTable.clear();
  }

  const emptyCells = getEmptyCells(board);

  if (depth === 0 || emptyCells.length === 0) {
    const result = {
      score: evaluateBoard(board).totalScore
    };
    transpositionTable.set(key, result);
    return result;
  }

  let worstScore = Infinity;
  let worstPlacement = null;

  // Optimized: only consider placements near existing tiles (reduces branching factor)
  const relevantCells = emptyCells.filter(cell => {
    const directions = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    for (const [dr, dc] of directions) {
      const nr = cell.row + dr;
      const nc = cell.col + dc;
      if (nr >= 0 && nr < board.length && nc >= 0 && nc < board[0].length) {
        if (board[nr][nc] !== 0) return true;
      }
    }
    return false;
  });

  // If no relevant cells, use all empty cells
  const cellsToConsider = relevantCells.length > 0 ? relevantCells : emptyCells;
  
  // Limit branching: only consider top 4 most constraining placements
  const candidatePlacements = [];
  for (const cell of cellsToConsider) {
    for (const tileValue of allowedTileValues) {
      const placedBoard = setCell(board, cell.row, cell.col, tileValue);
      const evalScore = evaluateBoard(placedBoard).totalScore;
      candidatePlacements.push({
        row: cell.row,
        col: cell.col,
        value: tileValue,
        board: placedBoard,
        evalScore
      });
    }
  }
  
  // Sort by worst outcome for player (lowest score is worst for us)
  candidatePlacements.sort((a, b) => a.evalScore - b.evalScore);
  
  // Only consider the worst few placements (adversarial assumption)
  const limit = Math.min(candidatePlacements.length, depth >= 3 ? 6 : 12);
  
  for (let i = 0; i < limit; i++) {
    const placement = candidatePlacements[i];
    const result = maximizeMove(placement.board, depth - 1, allowedTileValues);

    if (result.score < worstScore) {
      worstScore = result.score;
      worstPlacement = {
        row: placement.row,
        col: placement.col,
        value: placement.value
      };
    }
  }

  const finalResult = {
    score: worstScore,
    placement: worstPlacement
  };

  transpositionTable.set(key, finalResult);
  return finalResult;
}

function maximizeMove(board, depth, allowedTileValues) {
  const key = boardToKey(board, depth, "max", allowedTileValues);
  if (transpositionTable.has(key)) {
    return transpositionTable.get(key);
  }

  // Clear transposition table if it gets too large
  if (transpositionTable.size > MAX_TRANSPOSITION_TABLE_SIZE) {
    transpositionTable.clear();
  }

  if (depth === 0) {
    const result = {
      score: evaluateBoard(board).totalScore
    };
    transpositionTable.set(key, result);
    return result;
  }

  const orderedMoves = DIRECTIONS
    .map(direction => {
      const moveResult = applyMove(board, direction);
      if (!moveResult.moved) return null;

      const immediateEval = evaluateBoard(moveResult.board).totalScore;
      return {
        direction,
        moveResult,
        orderingScore: immediateEval + moveResult.scoreGained * 2
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.orderingScore - a.orderingScore);

  let bestScore = -Infinity;
  let bestDirection = null;
  let bestReply = null;

  if (orderedMoves.length === 0) {
    const result = {
      score: evaluateBoard(board).totalScore,
      direction: null,
      placement: null
    };
    transpositionTable.set(key, result);
    return result;
  }

  // Alpha-beta style pruning: only explore top moves
  const movesToConsider = Math.min(orderedMoves.length, depth >= 4 ? 3 : 4);
  
  for (let i = 0; i < movesToConsider; i++) {
    const item = orderedMoves[i];
    const minimized = minimizePlacement(
      item.moveResult.board,
      depth - 1,
      allowedTileValues
    );

    const combinedScore = minimized.score + item.moveResult.scoreGained * 2;

    if (combinedScore > bestScore) {
      bestScore = combinedScore;
      bestDirection = item.direction;
      bestReply = minimized.placement;
    }
  }

  const result = {
    score: bestScore,
    direction: bestDirection,
    placement: bestReply
  };

  transpositionTable.set(key, result);
  return result;
}

export function analyzeBestMove(board, depth = 3, allowedTileValues = [2, 4]) {
  transpositionTable.clear();

  const results = DIRECTIONS.map(direction => {
    const moveResult = applyMove(board, direction);

    if (!moveResult.moved) {
      return {
        direction,
        valid: false,
        totalScore: -Infinity
      };
    }

    const immediate = evaluateBoard(moveResult.board);
    const minimized = minimizePlacement(
      moveResult.board,
      depth - 1,
      allowedTileValues
    );

    return {
      direction,
      valid: true,
      totalScore: minimized.score + moveResult.scoreGained * 2,
      scoreGained: moveResult.scoreGained,
      evaluation: immediate,
      worstPlacement: minimized.placement
    };
  });

  const validResults = results.filter(result => result.valid);

  if (validResults.length === 0) {
    return {
      bestMove: null,
      message: "No valid moves available.",
      rankedMoves: results,
      depth
    };
  }

  validResults.sort((a, b) => b.totalScore - a.totalScore);
  const best = validResults[0];

  return {
    bestMove: best.direction,
    message: `Best move: ${capitalize(best.direction)} (pessimistic depth ${depth})`,
    bestEvaluation: best.evaluation,
    bestWorstPlacement: best.worstPlacement,
    rankedMoves: validResults,
    allMoves: results,
    depth
  };
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}