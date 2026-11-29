let onlineGame = null;     // id do jogo 
let onlineSource = null;   // EventSource do update 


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

    document.getElementById("cancel-online-btn").classList.add("hidden");
    animatePiecesToPosition(); 
    document.getElementById("resign-btn").classList.remove("hidden");
}

function showTurn(isMyTurn) {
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
    document.getElementById("resign-btn").classList.add("hidden");
    if (onlineSource) onlineSource.close();
    onlineSource = null;
    onlineGame = null;
    document.getElementById("cancel-online-btn").classList.add("hidden");
    document.getElementById("start-btn").classList.remove("hidden");
}

function loadServerBoard(data) {
    const myColor = data.players[window.currentUser.nick];
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            const piece = data.pieces[r][c];
            boardState[r][c] = piece === null ? 0 : (piece === myColor ? 1 : 2);
        }
    }
    updateBoardUI();
    updatePieceCounts();
}

function showDrawStatus(acceptedDraw, myNick) {
    if (acceptedDraw.includes(myNick)) {
        logMoveText("You proposed a draw. Waiting for the opponent...");
    } else {
        logMoveText("Your opponent proposed a draw. Click Draw to accept.");
    }
}