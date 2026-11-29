let onlineGame = null;     // id do jogo 
let onlineSource = null;   // EventSource do update 
let onlineMyTurn = false;
let onlineTurnKnown = false;
let onlineDirectionPlayer = 1;
let onlineTurnOwner = null;
let onlineTurnStartBoard = null;
let onlinePendingCapture = null;
let onlinePendingCaptureVisited = null;
let onlinePendingHuff = null;
let onlineJumping = false;
let onlineJumpBackup = null;


async function startOnlineGame() {
    if (window.currentUser === null) {
        alert("Please log in first.");
        openPopup("register");
        return;
    }

    try {
        onlineGame = await apiJoin();
    } catch (err) {
        alert(err.message);
        return;
    }

    document.getElementById("pvp-btn").classList.add("hidden");
    document.getElementById("start-ai-btn").classList.add("hidden");
    document.getElementById("online-btn").classList.add("hidden");
    document.getElementById("cancel-online-btn").classList.remove("hidden");

    document.getElementById("gameText").innerHTML = "";
    logMoveText("Waiting for an opponent...");

    onlineSource = apiUpdate(onlineGame, handleUpdate, handleOnlineError);
}

// cada mensagem que chega do servidor
function handleUpdate(data) {
    console.log("UPDATE", JSON.stringify(data));
    console.log("update:", data);

    const myNick = window.currentUser.nick;

    if (data.pieces && !gameStarted) {
        startOnlineMatch(data, myNick);
    }

    if (data.turn) {
        showTurn(data.turn === myNick);
    }

    //server keeps old board until the capture is finished, so this doesn't let those in-between updates overwrite this local simulation
    if (data.turn !== myNick || (Array.isArray(data.selected) && data.selected.length === 0)) {
        onlineJumping = false;
    }
    if (data.pieces && !onlineJumping) {
        loadServerBoard(data);
    }
    if (data.turn === myNick && !onlineJumping &&
        Array.isArray(data.selected) && data.selected.length === 0) {
        selectedPiece = null;      // the server says nothing is selected
        updateBoardUI();
    }

    if (data.turn && data.pieces) {
        trackOnlineTurn(data.turn, boardState);
    }

    if (data.winner !== undefined) {
        showWinner(data.winner);
        closeOnlineGame();
    }
    if (data.acceptedDraw) {
        showDrawStatus(data.acceptedDraw, myNick);
    }
}

function startOnlineMatch(data, myNick) {
    gameStarted = true;
    currentPlayer = 1;
    selectedPiece = null;
    chainPiece = null;
    chainVisited = [];
    huffTarget = null;
    onlinePendingCapture = null;
    onlinePendingCaptureVisited = null;
    onlinePendingHuff = null;
    onlineTurnKnown = Boolean(data.turn);
    onlineMyTurn = data.turn === myNick;
    onlineTurnOwner = data.turn || null;
    onlineTurnStartBoard = null;
    onlineJumping = false;
    onlineJumpBackup = null;

    const myColor = data.players[myNick];
    const myPiecesStartAtTop = data.pieces.slice(0, 2)
        .some(row => row.includes(myColor));
    onlineDirectionPlayer = myPiecesStartAtTop ? 2 : 1;

    const allNicks = Object.keys(data.players);
    const opponent = allNicks.find(nick => nick !== myNick);
    logMoveText(`Opponent found: ${opponent}`);

    document.getElementById("cancel-online-btn").classList.add("hidden");
    animatePiecesToPosition(); 
    document.getElementById("resign-btn").classList.remove("hidden");
}

function showTurn(isMyTurn) {
    onlineTurnKnown = true;
    onlineMyTurn = isMyTurn;
    if (!isMyTurn) {
        selectedPiece = null;
        chainPiece = null;
        chainVisited = [];
        updateBoardUI();
    }

    const indicator = document.getElementById("turn-indicator");
    if (isMyTurn) {
        indicator.textContent = "Your turn";
    } else {
        indicator.textContent = "Opponent's turn";
    }
}

function showWinner(winner) {
    if (winner) {
        logMoveText(`Winner: ${winner}`);
    } else {
        logMoveText("Game ended with no winner.");
    }
}

function handleOnlineError(err) {
    console.error(err);
    if (onlineJumpBackup) {                    // first jump rejected: undo local simulation
        boardState = onlineJumpBackup.board;
        selectedPiece = onlineJumpBackup.selected;
        chainPiece = onlineJumpBackup.chain;
        chainVisited = onlineJumpBackup.visited;
        onlineJumpBackup = null;
        onlineJumping = false;
        updateBoardUI();
        updatePieceCounts();
    }
    onlinePendingHuff = null;
    if (err instanceof Error) logMoveText(`Error: ${err.message}`);
}

// botão para cancelar matchmaking 
async function cancelOnlineGame() {
    if (onlineGame === null) return;
    try {
        await apiLeave(onlineGame);
    } catch (err) {
        alert(err.message);
    }
    logMoveText("Matchmaking cancelled.");
    closeOnlineGame();
}

function onlineDraw() {
    apiDraw(onlineGame).catch(err => logMoveText(`Error: ${err.message}`));
}

// fecha o EventSource e repõe os botões
function closeOnlineGame() {
    gameStarted = false;
    onlineMyTurn = false;
    onlineTurnKnown = false;
    selectedPiece = null;
    chainPiece = null;
    chainVisited = [];
    huffTarget = null;
    onlineTurnOwner = null;
    onlineTurnStartBoard = null;
    onlinePendingCapture = null;
    onlinePendingCaptureVisited = null;
    onlinePendingHuff = null;
    document.getElementById("resign-btn").classList.add("hidden");
    if (onlineSource) onlineSource.close();
    onlineSource = null;
    onlineGame = null;
    document.getElementById("cancel-online-btn").classList.add("hidden");
    document.getElementById("start-btn").classList.remove("hidden");
}

function loadServerBoard(data) {
    const myColor = data.players[window.currentUser.nick];
    let boardChanged = false;
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            const piece = data.pieces[r][c];
            const owner = piece === null ? 0 : (piece === myColor ? 1 : 2);
            if (boardState[r][c] !== owner) boardChanged = true;
            boardState[r][c] = owner;
        }
    }
    if (boardChanged) {
        if (onlinePendingCapture && onlineMyTurn) {
            selectedPiece = { ...onlinePendingCapture };
            chainPiece = { ...onlinePendingCapture };
        } else {
            selectedPiece = null;
            chainPiece = null;
            chainVisited = [];
        }
        onlinePendingCaptureVisited = null;
        if (onlinePendingHuff && boardState[onlinePendingHuff.row][onlinePendingHuff.col] === 0) {
            huffTarget = null;
        }
        onlinePendingCapture = null;
        onlinePendingHuff = null;
        logMoveText("Board updated.");
    }
    updateBoardUI();
    updatePieceCounts();
}

function trackOnlineTurn(turn, board) {
    if (onlineTurnOwner === null || onlineTurnStartBoard === null) {
        onlineTurnOwner = turn;
        onlineTurnStartBoard = cloneBoard(board);
        return;
    }

    if (turn === onlineTurnOwner) return;

    const myNick = window.currentUser.nick;
    if (onlineTurnOwner !== myNick && turn === myNick) {
        const startBoard = onlineTurnStartBoard;
        const opponentCaptured = countPieces(startBoard, 1) > countPieces(board, 1);
        const lastPiece = findMovedPiece(startBoard, board, 2);

        // opponent pieces that could have captured but the opponent didn't capture
        const candidates = [];
        if (!opponentCaptured && lastPiece) {
            generateMoves(startBoard, 2)
                .filter(move => move.captured.length > 0)
                .forEach(move => {
                    const [r, c] = move.path[0];   // where the capturing piece started
                    // if it was moved, it is now at lastPiece; otherwise it is still there
                    const pos = board[r][c] === 2 ? { row: r, col: c } : lastPiece;
                    if (!candidates.some(p => p.row === pos.row && p.col === pos.col)) {
                        candidates.push(pos);
                    }
                });
        }

        huffTarget = candidates.length ? { offender: 2, lastPiece, candidates } : null;

        if (huffTarget) {
            logMoveText("Your opponent skipped a capture. You may blow one of the highlighted pieces before moving.");
            updateBoardUI();
        }
    } else {
        huffTarget = null;
    }

    onlineTurnOwner = turn;
    onlineTurnStartBoard = cloneBoard(board);
}

function findMovedPiece(before, after, player) {
    let destination = null;
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            if (before[r][c] !== player || after[r][c] === player) continue;
            for (let toRow = 0; toRow < 5; toRow++) {
                for (let toCol = 0; toCol < 5; toCol++) {
                    if (before[toRow][toCol] !== player && after[toRow][toCol] === player) {
                        destination = { row: toRow, col: toCol };
                    }
                }
            }
        }
    }
    return destination;
}

function showDrawStatus(acceptedDraw, myNick) {
    if (acceptedDraw.includes(myNick)) {
        logMoveText("You proposed a draw. Waiting for the opponent...");
    } else {
        logMoveText("Your opponent proposed a draw. Click Draw to accept.");
    }
}