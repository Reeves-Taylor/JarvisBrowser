const chatForm = document.getElementById('chatForm');
const loginForm = document.getElementById('loginForm');
const canvas = document.querySelector('canvas');

let socket: WebSocket | undefined;

if (
	!(chatForm instanceof HTMLFormElement) ||
	!(canvas instanceof HTMLCanvasElement) ||
	!(loginForm instanceof HTMLFormElement)
) {
	throw new Error('Missing required elements');
}

const ctx = canvas.getContext('2d');

function showApp() {
	if (loginForm) loginForm.hidden = true;
	if (chatForm) chatForm.hidden = false;
	if (canvas) canvas.hidden = false;
	connect();
}

function showLogin() {
	if (loginForm) loginForm.hidden = false;
}

function connect() {
	if (socket && socket.readyState <= WebSocket.OPEN) return;

	socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
	socket.binaryType = 'arraybuffer';

	socket.addEventListener('message', async (e) => {
		if (!(e.data instanceof ArrayBuffer)) {
			console.log(`Message from server: ${e.data}`);
			return;
		}
		const bitmap = await createImageBitmap(new Blob([e.data], { type: 'image/jpeg' }));
		ctx?.drawImage(bitmap, 0, 0);
		bitmap.close();
	});

	socket.addEventListener('close', async () => {
		socket = undefined;
		const res = await fetch('/me').catch(() => undefined);
		if (res?.status === 401) showLogin();
	});
}

loginForm.addEventListener('submit', async (e) => {
	e.preventDefault();
	const data = new FormData(loginForm);
	const user = data.get('user');
	const pass = data.get('pass');
	if (typeof pass == 'string' && typeof user === 'string') {
		const res = await fetch('/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ username: user, password: pass }),
		});
		if (res.status === 200) {
			showApp();
		}
	}
});

chatForm.addEventListener('submit', async (e) => {
	e.preventDefault();
	const data = new FormData(chatForm);
	const message = data.get('message');
	if (typeof message === 'string') {
		sendMessage(message);
	}
});

function sendMessage(message: string) {
	if (socket?.readyState === WebSocket.OPEN) {
		socket.send(message);
	} else {
		console.warn('WebSocket is not open.');
	}
}

fetch('/me').then((res) => (res.status === 200 ? showApp() : showLogin()));
