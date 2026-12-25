// Browsers slow down the timers of a page in the background to one a minute,
// but not those of a worker. It only says "now"; the page looks what is due.
let timer: ReturnType<typeof setTimeout> | undefined;
onmessage = ({ data }: MessageEvent<number>) => {
  clearTimeout(timer);
  timer = setTimeout(() => postMessage(0), Math.max(0, data - Date.now()));
};
export {};
