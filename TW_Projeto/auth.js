document.addEventListener("DOMContentLoaded", () => {
    const status = document.getElementById("login-status");

    document.getElementById("panel-register").addEventListener("submit", async (e) => {
        e.preventDefault();
        const nick = document.getElementById("reg-user").value.trim();
        const password = document.getElementById("reg-pass").value;
        try {
            await apiRegister(nick, password);
            status.textContent = "Successfully authenticated";
            setTimeout(closePopup, 1000);   
        } catch (err) {
            status.textContent = "Error: " + err.message;
        }
    });
});