// rules.js são as regras do Alquerque 
// Funções sobre o tabuleiro

const SIZE = 5;
const DIRECTIONS = [[-1,-1], [-1,0], [-1,1], [0,-1], [0,1], [1,-1], [1,0], [1,1]];

module.exports.size = SIZE;

function inside(r, c) {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

// linhas horizontais e verticais existem sempre; diagonais só a partir de pontos com (linha+coluna) par
function lineExists(r, c, dr, dc) {
    return dr === 0 || dc === 0 || (r + c) % 2 === 0;
}

// ver se a lista de posições contém (r, c)
function contains(list, r, c) {
    for (let p of list) {
        if (p.row === r && p.column === c)
            return true;
    }
    return false;
}
module.exports.contains = contains;

// O jogador inicial fica em baixo (linhas 3 e 4); a fila central tem 2 peças à direita de cada jogador
module.exports.initialBoard = function(initialColor, otherColor) {
    const board = [];
    for (let r = 0; r < SIZE; r++) {
        const row = [];
        for (let c = 0; c < SIZE; c++) {
            let cell;
            if (r < 2)       cell = otherColor;
            else if (r > 2)  cell = initialColor;
            else if (c < 2)  cell = otherColor;
            else if (c === 2) cell = null;
            else             cell = initialColor;
            row.push(cell);
        }
        board.push(row);
    }
    return board;
}

module.exports.copyBoard = function(board) {
    const copy = [];
    for (let r = 0; r < SIZE; r++) {
        const row = [];
        for (let c = 0; c < SIZE; c++)
            row.push(board[r][c]);
        copy.push(row);
    }
    return copy;
}

module.exports.countPieces = function(board, color) {
    let n = 0;
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (board[r][c] === color) n++;
        }
    }
    return n;
}

// sentido de avanço (variação de linha): o jogador inicial sobe (-1), o outro desce (+1)
module.exports.forward = function(color, initialColor) {
    return color === initialColor ? -1 : 1;
}

// movimentos simples da peça em (r, c): casas adjacentes livres, ligadas por uma linha, sem retroceder
module.exports.steps = function(board, r, c, forward) {
    const list = [];
    for (let d of DIRECTIONS) {
        const dr = d[0], dc = d[1];
        if (dr !== 0 && dr !== forward) continue;
        const nr = r + dr, nc = c + dc;
        if (inside(nr, nc) && lineExists(r, c, dr, dc) && board[nr][nc] === null)
            list.push({ row: nr, column: nc });
    }
    return list;
}

// capturas da peça em (r, c): salta sobre peça adversária para a casa livre seguinte (qualquer sentido)
// visited = posições onde a peça já passou nesta jogada (não pode repetir)
module.exports.jumps = function(board, r, c, color, visited) {
    const list = [];
    for (let d of DIRECTIONS) {
        const mr = r + d[0],     mc = c + d[1];
        const lr = r + 2 * d[0], lc = c + 2 * d[1];
        if (!inside(lr, lc) || !lineExists(r, c, d[0], d[1])) continue;
        const mid = board[mr][mc];
        if (mid !== null && mid !== color && board[lr][lc] === null && !contains(visited, lr, lc))
            list.push({ row: lr, column: lc, midRow: mr, midColumn: mc });
    }
    return list;
}

// peças da cor dada que podem capturar
module.exports.piecesThatCanCapture = function(board, color) {
    const list = [];
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (board[r][c] === color && module.exports.jumps(board, r, c, color, []).length > 0)
                list.push({ row: r, column: c });
        }
    }
    return list;
}

// o jogador tem alguma jogada (movimento ou captura)?
module.exports.hasAnyMove = function(board, color, forward) {
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (board[r][c] !== color) continue;
            if (module.exports.steps(board, r, c, forward).length > 0) return true;
            if (module.exports.jumps(board, r, c, color, []).length > 0) return true;
        }
    }
    return false;
}

// verifica se posições são a mesma casa?
module.exports.igual = function(a, b) {
    return a.row === b.row && a.column === b.column;
}

// passa a peça de uma casa para outra
module.exports.mover = function(board, de, para) {
    board[para.row][para.column] = board[de.row][de.column];
    board[de.row][de.column] = null;
}

// position tem de ser {row, column}, inteiros dentro do tabuleiro
module.exports.posicaoValida = function(p) {
    return typeof p === 'object' && p !== null
        && typeof p.row === 'number' && typeof p.column === 'number'
        && p.row === Math.floor(p.row) && p.column === Math.floor(p.column)
        && inside(p.row, p.column);
}