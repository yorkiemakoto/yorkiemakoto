const paths = {
 volume:'M11 4 6 8H3v8h3l5 4z M15 9a4.5 4.5 0 0 1 0 6 M18 5.5a9 9 0 0 1 0 13',
 muted:'M11 4 6 8H3v8h3l5 4z M16 9l6 6 M22 9l-6 6',
 replay:'M3 4v6h6 M3.6 10a9 9 0 1 1 .6 6',
 pause:'M8 5v14 M16 5v14', play:'M7 4l12 8-12 8z',
 chat:'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5', layers:'m12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
 link:'m10 14 4-4 M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0 M16 8l1-1a4 4 0 1 1 6 6l-4 4a4 4 0 0 1-6 0',
 settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6', terminal:'M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4',
 menu:'M3 6h18 M3 12h18 M3 18h18', plus:'M12 5v14 M5 12h14', branch:'M6 4v16 M6 15c8 0 12-3 12-10 M4 4h4v3H4z M16 3h4v4h-4z',
 activity:'M2 13h5l3-8 4 14 3-7h5', spark:'m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z',
 code:'m7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16', arrow:'M5 12h14 M14 7l5 5-5 5',
 clip:'m8 14 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7L14 2', down:'m6 9 6 6 6-6', send:'M3 11 21 3l-6 18-4-7z M11 14 21 3',
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3', clock:'M12 3a9 9 0 1 0 .1 0 M12 7v6l4 2', upload:'M12 17V3 M7 8l5-5 5 5 M3 17v4h18v-4'
};
function icon(name){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'}
function icons(){document.querySelectorAll('[data-i]').forEach(el=>{el.innerHTML=icon(el.dataset.i);el.removeAttribute('data-i')})}
