export const WIDTH = 1280;
export const HEIGHT = 800;

export type MouseMessage = {
	type: 'mouse';
	action: 'down' | 'up' | 'move';
	x: number;
	y: number;
	button: 'none' | 'left' | 'middle' | 'right';
	modifiers: number;
};
export type WheelMessage = { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number };
export type ClientMessage = MouseMessage | WheelMessage;

function handle(msg: ClientMessage) {
	switch (msg.type) {
		case 'mouse':
			return msg.action; // allowed: TS knows this is a MouseMessage
		case 'wheel':
			return msg.deltaY; // allowed: TS knows this is a WheelMessage
	}
}
