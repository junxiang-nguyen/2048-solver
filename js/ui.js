export function renderBoard(state, onCellClick) {
  const boardEl = document.getElementById("board");
  boardEl.innerHTML = "";
  boardEl.style.gridTemplateColumns = `repeat(${state.cols}, 80px)`;

  state.board.forEach((row, rowIndex) => {
    row.forEach((value, colIndex) => {
      const cell = document.createElement("div");
      cell.className = "cell";

      if (value === 0) {
        cell.classList.add("empty");
        cell.textContent = "0";
      } else {
        cell.textContent = value;
        // Handle values beyond predefined classes by using the v prefix
        // CSS will fall back gracefully if class doesn't exist
        cell.classList.add(`v${value}`);
        
        // For very large numbers, reduce font size further
        if (value >= 16384) {
          cell.style.fontSize = "10px";
        } else if (value >= 8192) {
          cell.style.fontSize = "11px";
        } else if (value >= 4096) {
          cell.style.fontSize = "12px";
        }
      }

      cell.addEventListener("click", () => {
        onCellClick(rowIndex, colIndex);
      });

      boardEl.appendChild(cell);
    });
  });
}