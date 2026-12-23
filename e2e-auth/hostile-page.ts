/** An HTML file that tries everything to run code or contact `host`. */
export const HOSTILE = (host: string) => `<!doctype html><html manifest="${host}/m" onload="alert(1)"><head>
<title>Hi</title><base href="${host}/"><meta http-equiv="refresh" content="0;url=${host}/refresh">
<meta http-equiv="Content-Security-Policy" content="default-src *">
<link rel="stylesheet" href="${host}/a.css"><link rel="preconnect" href="${host}"><link rel="dns-prefetch" href="${host}"><link rel="prefetch" href="${host}/p">
<style>@import url("${host}/i.css"); @font-face{font-family:x;src:url(${host}/f.woff)} body{background:url(${host}/bg.png);font-family:x} h1{color:rgb(1,2,3)}</style>
<script>fetch("${host}/js");top.document.title="owned"</script><script src="${host}/s.js"></script></head>
<body background="${host}/body.png" onload="fetch('${host}/onload')"><h1>Hello family</h1>
<img src="${host}/img.png" srcset="${host}/2x.png 2x" onerror="fetch('${host}/onerror')"><img id="ok" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<iframe src="${host}/frame"></iframe><iframe srcdoc="<script>1</script>"></iframe><object data="${host}/o"></object><embed src="${host}/e">
<video poster="${host}/poster" src="${host}/v" autoplay></video><audio src="${host}/a" autoplay></audio>
<form action="${host}/form"><input name="q" autofocus onfocus="fetch('${host}/focus')"><button id="send">Send</button></form>
<a id="leave" href="${host}/click" ping="${host}/ping">Click me</a><a id="js" href="java&#10;script:alert(1)">js</a><a href="#part">Part</a>
<svg><image href="${host}/svg.png"/><use xlink:href="${host}/u.svg#a"/><a href="${host}/sa"><text>x</text></a><script>alert(1)</script></svg>
<div style="background:url(${host}/inline.png)">styled</div></body></html>`;
