import { FONT } from './font';

export const iconCss = '.icon{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}';

export const cardCss = `
${iconCss}
.card{box-sizing:border-box;width:348px;max-width:100%;padding:14px 16px 4px;background:var(--paper);color:var(--ink);font:15px/1.42 ${FONT};text-align:left;letter-spacing:normal;overflow-wrap:anywhere}
.card *{box-sizing:border-box}
.card p,.card dl,.card dd,.card ul{margin:0;padding:0}
.card .head{color:var(--muted);font-size:13px;line-height:1.3}
.card .head strong{margin-right:4px;font-size:19px;font-weight:700;color:var(--ink)}
.card dl>div{margin-top:8px}
.card dt{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.card dl>.translation:first-child{margin-top:2px}
.card .translation dd{color:var(--accent);font-size:19px;font-weight:650;line-height:1.25;letter-spacing:-.005em}
.card .side{color:var(--muted);font-size:14px}
.card .side dt{all:unset;font-weight:600}.card .side dt:after{content:': '}
.card .side dd{display:inline}
.card .status{margin-top:8px;font-size:13.5px;color:var(--muted)}
.card .status.warn{color:var(--warn)}
.card .options{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.card .options>*{display:inline-flex;align-items:baseline;gap:5px;max-width:100%;min-height:32px;padding:5px 12px;border:1px solid var(--rule);border-radius:16px;font-size:14px;line-height:20px;text-align:left}
.card .options>.on{color:var(--accent);background:var(--accentSoft);border-color:var(--accent);font-weight:600}
.card .options>button{flex-wrap:wrap;justify-content:flex-start;row-gap:0}
.card .options small{color:var(--muted);font-size:12.5px;line-height:1.4}
.card .foot{display:flex;align-items:center;gap:0;min-height:44px;margin:12px -16px 0;padding:4px 8px 4px 16px;border-top:1px solid var(--rule)}
.card .state{flex:1 1 auto;min-width:0;margin-right:6px;color:var(--muted);font-size:12.5px;line-height:1.35}
.card .state>span{display:flex;align-items:center;gap:5px;color:var(--ink);font-size:13.5px}
.card .state .icon{color:var(--accent)}
.card button{display:inline-flex;align-items:center;justify-content:center;flex:none;font:inherit;font-size:14px;min-height:36px;padding:0 9px;color:var(--ink);background:none;border:0;border-radius:8px;cursor:pointer}
.card button:hover{background:var(--quiet)}
.card .options>button{font-size:14px;border:1px solid var(--rule)}
.card .options>button:hover{background:var(--accentSoft);border-color:var(--accent)}
.card button.primary{padding:0 14px;background:var(--accent);color:var(--onAccent);font-weight:600}
.card button.primary:hover{background:var(--accent);box-shadow:inset 0 0 0 100px rgb(0 0 0/.12)}
.card button.square{width:34px;padding:0}
.card button[aria-pressed=true]{color:var(--accent);background:var(--accentSoft)}.card button[aria-pressed=true] path{fill:currentColor}
.card button[aria-expanded=true] .icon{transform:rotate(180deg)}
.card button.link{min-height:28px;padding:0;color:var(--accent);font-size:inherit;text-align:left;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
.card button.link:hover{background:none;text-decoration-thickness:2px}
.card .phrase{display:flex;margin-top:6px;font-weight:600}
.card :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.card h3,.card summary{margin:0;color:var(--muted);font-size:13px;font-weight:500;line-height:1.4}
.card summary{width:max-content;max-width:100%;cursor:pointer}
.card .part{margin-top:12px}
.card .part ul{margin-top:4px;padding-left:16px;font-size:14px}
.card .part li+li{margin-top:3px}
.card .part .options{margin-top:6px}
.card .drawer{margin:0 -16px;padding:0 16px 10px;border-top:1px solid var(--rule)}
.card .drawer[hidden]{display:none}
.card .extend{display:flex;gap:6px;margin-top:6px}
.card .extend button,.card form button{flex:1 1 auto;gap:6px;border:1px solid var(--rule)}
.card form{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
.card form button{flex:0 0 auto}
.card input,.card select{font:inherit;font-size:14px;min-width:0;height:36px;flex:1 1 96px;padding:0 8px;color:var(--ink);background:var(--paper);border:1px solid var(--muted);border-radius:8px}
.card.embedded{width:100%;padding:0;background:none}
.card.embedded>:first-child,.card.embedded>dl:first-child>:first-child{margin-top:0}
`;
