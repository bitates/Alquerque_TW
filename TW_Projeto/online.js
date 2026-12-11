let onlineGame = null;     // id do jogo 
let onlineSource = null;   // EventSource do update 
let serverSelected = null; // peça que o servidor tem selecionada
let onlineMyId = 1;        // 1 = as minhas peças começam em baixo, 2 = começam em cima 
let onlineMyTurn = false;  // (vem do data.turn do servidor)
let lastTurn = null;       // turn do update anterior, para saber se o meu turno acabou de começar
let onlineChain = null;      // casa onde a peça caiu numa captura que o servidor ainda não fechou
let onlinePendingMove = null; // destino de uma jogada simples que ainda não foi enviada e espera pelo spacebar
let onlineChainBoard = null; // tabuleiro com a jogada já feita no ecrã 
let lastServerData = null;   // último update do servidor, para repor o tabuleiro se a jogada falhar
let turnStartBoard = null; // tabuleiro no início do turno, para ver se o adversário podia ter comido
let lastOnlineDrawState = null;


// mostra a peça a mover de "from" para "to" (e tira a peça comida, se for captura)
function previewOnlineMove(from, to, isCapture) {
    animarMovimento(from, to, boardState[from.row][from.col]);   // a peça desliza no canvas
    boardState[to.row][to.col] = boardState[from.row][from.col];
    boardState[from.row][from.col] = 0;
    if (isCapture) {
        const midRow = (from.row + to.row) / 2, midCol = (from.col + to.col) / 2;
        boardState[midRow][midCol] = 0;
        playSound("Audio/eatPieceSFX.mp3");
    }
    onlineChainBoard = cloneBoard(boardState);
    selectedPiece = { row: to.row, col: to.col };
    updateBoardUI();
    updatePieceCounts();
}

function onlineCaptureDone(from, to) {
    if (!onlineChain) chainVisited = [{ row: from.row, col: from.col }];
    chainVisited.push({ row: to.row, col: to.col });
    onlineChain = { row: to.row, col: to.col };
    chainPiece = onlineChain;
    previewOnlineMove(from, to, true);
}

function stageOnlineMove(from, to) {
    onlinePendingMove = { row: to.row, col: to.col };
    previewOnlineMove(from, to, false);
    selectedPiece = null;
    updateBoardUI();
}

// Espaço, envia ao servidor o que falta para fechar a jogada
async function finishOnlineTurn() {
    const target = onlineChain || onlinePendingMove;
    if (!target) return;
    try {
        await apiNotify(onlineGame, { row: target.row, column: target.col });
        resetOnlineChain();
    } catch (err) {
        logMoveText(`Error: ${err.message}`);
        resetOnlineChain();
        if (lastServerData) loadServerBoard(lastServerData);
    }
}

function resetOnlineChain() {
    onlineChain = null;
    onlinePendingMove = null;
    onlineChainBoard = null;
    chainPiece = null;
    chainVisited = [];
}

function countPieces(board, player) {
    let n = 0;
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            if (board[r][c] === player) n++;
        }
    }
    return n;
}

// peças do adversário que podiam ter comido no turno dele e não comeram
function findOnlineHuffable(before, after) {
    console.log("HUFF before:", JSON.stringify(before), "\nafter:", JSON.stringify(after));
    const opp = opponentOf(onlineMyId);
    if (countPieces(after, onlineMyId) < countPieces(before, onlineMyId)) return [];

    const savedBoard = boardState, savedPlayer = currentPlayer, savedVisited = chainVisited;
    boardState = before;
    currentPlayer = opp;
    chainVisited = [];
    let pieces = piecesThatCanCapture();
    boardState = savedBoard;
    currentPlayer = savedPlayer;
    chainVisited = savedVisited;

    // se a peça que podia comer foi a que se mexeu, passa a estar na casa nova
    let from = null, to = null;
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            if (before[r][c] === opp && after[r][c] === 0) from = { row: r, col: c };
            if (before[r][c] === 0 && after[r][c] === opp) to = { row: r, col: c };
        }
    }
    if (from && to) {
        for (const p of pieces) {
            if (p.row === from.row && p.col === from.col) {
                p.row = to.row;
                p.col = to.col;
            }
        }
    }
    return pieces;
}


async function startOnlineGame() {
    if (currentUser === null) {
         document.getElementById("login-status").textContent = "Please log in first.";
        openPopup("register");
        return;
    }

    gameStarted = false;
    if (timerInterval) clearInterval(timerInterval);
    try {
        onlineGame = await apiJoin();
    } catch (err) {
        handleOnlineError(err);
        return;
    }
    


    document.getElementById("pvp-btn").className = "gbtn hidden";
    document.getElementById("start-ai-btn").className = "gbtn hidden";
    document.getElementById("online-btn").className = "gbtn hidden";
    document.getElementById("cancel-online-btn").className = "gbtn";
    showOnlineHint(true);

    document.getElementById("gameText").textContent = "";
    logMoveText("Waiting for an opponent...");

    onlineSource = apiUpdate(onlineGame, handleUpdate, handleOnlineError);
}

// cada mensagem que chega do servidor
function handleUpdate(data) {
    console.log("update:", data);

    const myNick = currentUser.nick;
    const turnChanged = data.turn !== lastTurn;

    if (data.pieces && !gameStarted) startOnlineMatch(data, myNick);
    if (data.pieces && lastServerData) playOpponentSound(lastServerData, data, myNick);
    if (data.pieces) {
        lastServerData = data;
        loadServerBoard(data);
    }

    if (turnChanged && data.pieces) {
        huffTarget = null;
        if (data.turn === myNick && turnStartBoard) {
            const pieces = findOnlineHuffable(turnStartBoard, boardState);
            if (pieces.length > 0) {
                huffTarget = { offender: opponentOf(onlineMyId), pieces };
                if (showHints()) logMoveText("Huff! Your opponent could have captured but didn't. Click a highlighted piece to huff it, or play normally.");
                updateBoardUI();
            }
        }
        turnStartBoard = cloneBoard(boardState);
    }

    if (data.turn) {
        showTurn(data.turn === myNick);
    }

    if (data.winner !== undefined) {
        showWinner(data.winner);
        closeOnlineGame();
    }
    if (data.acceptedDraw && data.winner === undefined) {
        showDrawStatus(data.acceptedDraw, myNick);
    }
}

// som das jogadas do adversário 
function playOpponentSound(before, after, myNick) {
    if (before.turn === myNick) return;
    const myColor = after.players[myNick];
    let de = null, para = null;   // peça do adversário que se mexeu
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            const antes = before.pieces[r][c], depois = after.pieces[r][c];
            if (antes !== null && antes !== myColor && depois === null) de = { row: r, col: c };
            if (antes === null && depois !== null && depois !== myColor) para = { row: r, col: c };
        }
    }
    if (de && para) animarMovimento(de, para, opponentOf(onlineMyId));
    function count(board, color) {
        let n = 0;
        for (const linha of board) {
            for (const p of linha) {
                if (p === color) n++;
            }
        }
        return n;
    }
    if (count(after.pieces, myColor) < count(before.pieces, myColor)) {
        playSound("Audio/eatPieceSFX.mp3");     
    } else if (JSON.stringify(after.pieces) !== JSON.stringify(before.pieces)) {
        playSound("Audio/clickSFX.mp3");       
    }
}

function startOnlineMatch(data, myNick) {
    gameStarted = true;
    resetOnlineChain();

    let opponent = null;
    for (const nick in data.players) {
        if (nick !== myNick) opponent = nick;
    }
    logMoveText("Opponent found: " + opponent);
    const myAtTop = data.pieces[0][0] === data.players[myNick];
    onlineMyId = myAtTop ? 2 : 1;
    document.querySelector(".board-grid").setAttribute("class", myAtTop ? "board-grid rotated" : "board-grid");
    setPlayerNames(onlineMyId === 1 ? myNick + " (you)" : opponent,
                   onlineMyId === 2 ? myNick + " (you)" : opponent);
    document.getElementById("cancel-online-btn").className = "gbtn hidden";
    animatePiecesToPosition(); 
    document.getElementById("draw-btn").className = "gbtn";
    document.getElementById("resign-btn").className = "gbtn";
    startOnlineTimer();
}

// timer do online
function startOnlineTimer() {
    timeLeft1 = gameTime;
    timeLeft2 = gameTime;
    updateTimerUI();
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        const activeId = onlineMyTurn ? onlineMyId : opponentOf(onlineMyId);

        if (activeId === 1) {
            if (timeLeft1 > 0) timeLeft1--;
        } else {
            if (timeLeft2 > 0) timeLeft2--;
        }
        const myTime = onlineMyId === 1 ? timeLeft1 : timeLeft2;
        if (onlineMyTurn && myTime === 0) {
            clearInterval(timerInterval);
            logMoveText("Time's up! You lost.");
            resignGame();
        }

        updateTimerUI();
    }, 1000);
}

// mete os nomes (card 1 = peças id 1, card 2 = peças id 2)
function setPlayerNames(name1, name2) {
    document.querySelector("#player1-card .player-name").textContent = name1;
    document.querySelector("#player2-card .player-name").textContent = name2;
}

function showTurn(isMyTurn) {
    onlineMyTurn = isMyTurn;
    const activeId = isMyTurn ? onlineMyId : opponentOf(onlineMyId);
    // usa o id real do jogador ativo (1 ou 2)
    document.getElementById("player1-card").className = activeId === 1 ? "player-card active" : "player-card";
    document.getElementById("player2-card").className = activeId === 2 ? "player-card active" : "player-card";
    const indicator = document.getElementById("turn-indicator");
    if (isMyTurn) {
        indicator.textContent = "Your turn";
    } else {
        indicator.textContent = "Opponent's turn";
    }
}

function showWinner(winner) {
    let message;

    if (winner === currentUser.nick) {
        message = "You won!";
    } else if (winner) {
        message = `You lost! Winner: ${winner}`;
    } else {
        message = "Game ended with no winner.";
    }

    logMoveText(message);
    playSound("Audio/DrawResignSFX.mp3");
    document.getElementById("endGameMessage").textContent = message;
    document.querySelector("#panel-endGame .btn-easy").style.display = "none";
    openPopup("endGame");
}

function handleOnlineError(err) {
    console.log(err);
    if (err instanceof Error) logMoveText(`Error: ${err.message}`);
}

// botão para cancelar matchmaking 
async function cancelOnlineGame() {
    if (onlineGame === null) return;
    try {
        await apiLeave(onlineGame);
    } catch (err) {
        handleOnlineError(err)
    }
    logMoveText("Matchmaking cancelled.");
    closeOnlineGame();
}

function onlineDraw() {
    apiDraw(onlineGame).catch(err => logMoveText(`Error: ${err.message}`));
}

function respondToOnlineDraw(accepted) {
    closePopup();
    if (accepted) {
        onlineDraw();
    } else {
        logMoveText("You declined the draw offer.");
    }
}

// no online, a caixa da dificuldade mostra como terminar a jogada (Espaço)
function showOnlineHint(online) {
    document.getElementById("difficulty-box").className = "";
    document.getElementById("difficulty-label").className = online ? "hidden" : "";
    document.getElementById("online-hint").className = online ? "" : "hidden";
}

// fecha o EventSource e repõe os botões
function closeOnlineGame() {
    showOnlineHint(false);
    gameStarted = false;
    clearInterval(timerInterval);
    onlineMyTurn = false;
    lastTurn = null;
    lastOnlineDrawState = null;
    turnStartBoard = null;
    huffTarget = null;
    lastServerData = null;
    resetOnlineChain();
    document.querySelector(".board-grid").setAttribute("class", "board-grid");
    onlineMyId = 1;
    setPlayerNames("Player 1", "Player 2");
    document.getElementById("draw-btn").className = "gbtn hidden";
    document.getElementById("resign-btn").className = "gbtn hidden";
    if (onlineSource) onlineSource.close();
    onlineSource = null;
    onlineGame = null;
    document.getElementById("cancel-online-btn").className = "gbtn hidden";
    document.getElementById("start-btn").className = "gbtn";
    serverSelected = null;
}

function loadServerBoard(data) {
    const myColor = data.players[currentUser.nick];
    
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            const piece = data.pieces[r][c];
            boardState[r][c] = piece === null ? 0 : (piece === myColor ? onlineMyId : opponentOf(onlineMyId));
        }
    }
    // a seleção é guardada no servidor: mostra-a localmente para dar feedback e dicas
    // currentPlayer = o meu id local, para isvalidMove/isvalidEat usarem o sentido certo
    currentPlayer = onlineMyId;
    serverSelected = null;

    const myNick = currentUser.nick;
    const turnContinues = data.turn === myNick && lastTurn === myNick;

    // a meio de uma captura o servidor ainda manda o tabuleiro antigo: mostra o simulado
    if (onlineChainBoard && turnContinues) {
        boardState = cloneBoard(onlineChainBoard);
    } else if (onlineChainBoard) {
        resetOnlineChain();
    }
    if (turnContinues && data.selected && data.selected.length > 0) {
        const sel = data.selected[data.selected.length - 1];
        serverSelected = { row: sel.row, col: sel.column };
    }
    lastTurn = data.turn;

    // jogada simples à espera do Espaço
    selectedPiece = onlinePendingMove ? null : serverSelected;

    updateBoardUI();
    updatePieceCounts();
}

function showDrawStatus(acceptedDraw, myNick) {
    const state = JSON.stringify([...acceptedDraw].sort());
    if (state === lastOnlineDrawState) return;
    lastOnlineDrawState = state;
    if (acceptedDraw.length === 0) return;

    if (acceptedDraw.includes(myNick)) {
        if (acceptedDraw.length > 1) {
            logMoveText("Both players accepted the draw.");
        } else {
            logMoveText("You proposed a draw. Waiting for the opponent...");
        }
    } else {
        logMoveText("Your opponent proposed a draw.");
        openPopup("draw");
    }
}