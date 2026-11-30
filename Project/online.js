let onlineGame = null;     // id do jogo 
let onlineSource = null;   // EventSource do update 
let serverSelected = null; // peça que o servidor tem selecionada
let onlineMyId = 1;        // 1 = as minhas peças começam em baixo, 2 = começam em cima (tabuleiro rodado)
let onlineMyTurn = false;  // é a minha vez? (vem do data.turn do servidor)

// RODAR TABULEIRO CSS PARA O P2 FICAR TAMBEM COM AS PEÇAS EM BAIXO

async function startOnlineGame() {
    if (window.currentUser === null) {
        alert("Please log in first.");
        openPopup("register");
        return;
    }

    // garante que um jogo local anterior não deixa gameStarted = true (senão startOnlineMatch nunca corre)
    gameStarted = false;
    if (timerInterval) clearInterval(timerInterval);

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
    console.log("update:", data);

    const myNick = window.currentUser.nick;

    if (data.pieces && !gameStarted) {
        startOnlineMatch(data, myNick);
    }

    if (data.pieces) {
        loadServerBoard(data);
    }

    if (data.turn) {
        showTurn(data.turn === myNick);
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

    const allNicks = Object.keys(data.players);
    const opponent = allNicks.find(nick => nick !== myNick);
    logMoveText(`Opponent found: ${opponent}`);
    // se as minhas peças começam em cima, sou o "jogador 2" localmente (avança para baixo) e o tabuleiro roda
    const myAtTop = data.pieces[0][0] === data.players[myNick];
    onlineMyId = myAtTop ? 2 : 1;
    document.querySelector(".board-grid").classList.toggle("rotated", myAtTop);
    document.getElementById("cancel-online-btn").classList.add("hidden");
    animatePiecesToPosition(); 
    document.getElementById("resign-btn").classList.remove("hidden");
    startOnlineTimer();
}

// timer do online: timer-p1 (cartão de baixo) = eu, timer-p2 (cartão de cima) = adversário
function startOnlineTimer() {
    timeLeft1 = gameTime;
    timeLeft2 = gameTime;
    updateTimerUI();
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        if (onlineMyTurn) {
            if (timeLeft1 > 0) timeLeft1--;
            if (timeLeft1 === 0) {
                clearInterval(timerInterval);
                logMoveText("Time's up! You lost.");
                resignGame(); // avisa o servidor (leave) -> o adversário ganha
            }
        } else {
            if (timeLeft2 > 0) timeLeft2--;
        }
        updateTimerUI();
    }, 1000);
}

function showTurn(isMyTurn) {
    onlineMyTurn = isMyTurn;
    // destaca o cartão de quem está a jogar (o de baixo sou eu)
    document.getElementById("player1-card").classList.toggle("active", isMyTurn);
    document.getElementById("player2-card").classList.toggle("active", !isMyTurn);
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
    clearInterval(timerInterval);
    onlineMyTurn = false;
    document.querySelector(".board-grid").classList.remove("rotated");
    onlineMyId = 1;
    document.getElementById("resign-btn").classList.add("hidden");
    if (onlineSource) onlineSource.close();
    onlineSource = null;
    onlineGame = null;
    document.getElementById("cancel-online-btn").classList.add("hidden");
    document.getElementById("start-btn").classList.remove("hidden");
    serverSelected = null;
}

function loadServerBoard(data) {
    const myColor = data.players[window.currentUser.nick];
    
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

    if (data.turn === window.currentUser.nick && data.selected && data.selected.length > 0) {
        const sel = data.selected[data.selected.length - 1];
        serverSelected = { row: sel.row, col: sel.column };
    }

    selectedPiece = serverSelected;

    updateBoardUI();
    const { p1Count, p2Count } = updatePieceCounts();
    // o cartão de baixo (p1-count) mostra sempre as minhas peças
    if (onlineMyId === 2) {
        document.getElementById("p1-count").textContent = p2Count;
        document.getElementById("p2-count").textContent = p1Count;
    }
}

function showDrawStatus(acceptedDraw, myNick) {
    if (acceptedDraw.includes(myNick)) {
        logMoveText("You proposed a draw. Waiting for the opponent...");
    } else {
        logMoveText("Your opponent proposed a draw. Click Draw to accept.");
    }
}