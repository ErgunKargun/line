export const cardCss = `
.card{box-sizing:border-box;width:340px;max-width:100%;padding:14px 16px 10px;background:var(--raised);color:var(--ink);border:1px solid var(--rule);border-left:3px solid var(--accent);border-radius:3px;font:14px/1.45 system-ui,sans-serif;text-align:left;letter-spacing:normal;overflow-wrap:anywhere}
.card *{box-sizing:border-box}
.card .head{margin:0 0 8px;font-size:13px;color:var(--muted);line-height:1.35}
.card .head strong{font:600 20px/1.2 Georgia,'Iowan Old Style','Times New Roman',serif;color:var(--ink)}
.card dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:6px 10px}
.card dt{font-size:11px;font-weight:600;color:var(--muted);padding-top:3px;white-space:nowrap}
.card dd{margin:0}
.card .translation{font-weight:600;font-size:15px}
.card .wide{grid-column:1/-1}
.card dt.wide{padding-top:4px}
.card dt.wide+dd.wide{margin-top:-5px}
.card .status{margin:8px 0 0;font-size:12.5px;color:var(--muted)}
.card .status.warn{color:var(--accent)}
.card .options{margin:2px 0 0;font-size:12.5px}
.card .options button{display:block;width:100%;text-align:left;margin:0;padding:5px 6px;border:0}
.card .options small{color:var(--muted);font-size:11.5px}
.card .foot{display:flex;flex-wrap:wrap;gap:2px 4px;align-items:center;margin:10px 0 0;padding-top:6px;border-top:1px solid var(--rule)}
.card .foot .grow{flex:1 1 auto;font-size:12px;color:var(--muted)}
.card .bar{display:flex;flex-wrap:wrap;gap:2px;margin:2px -7px 0}
.card button{font:inherit;font-size:12.5px;min-height:28px;padding:3px 7px;color:var(--ink);background:none;border:1px solid transparent;border-radius:3px;cursor:pointer}
.card button:hover{background:var(--accentSoft)}
.card button.primary{background:var(--accent);color:var(--onAccent)}
.card button.link{padding-left:0;padding-right:0;color:var(--accent);text-decoration:underline;text-underline-offset:2px}
.card button:focus-visible,.card summary:focus-visible,.card input:focus-visible,.card select:focus-visible,.card:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.card details{font-size:12.5px;margin-top:6px}
.card summary{cursor:pointer;color:var(--muted)}
.card details ul{margin:4px 0 0;padding-left:18px}
.card form{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center}
.card input,.card select{font:inherit;min-width:0;flex:1 1 90px;padding:4px 6px;color:var(--ink);background:var(--paper);border:1px solid var(--muted);border-radius:3px}
.card .source{font-size:11.5px;color:var(--muted);font-weight:400}
`;
