// "Dollars" name and logo, plus keeping the Deriv login when a tab is closed.
const fs = require('node:fs');
const path = require('node:path');

const ICON =
  '<circle cx="16" cy="16" r="15" fill="#16a34a"/><text x="16" y="23" font-family="Arial,sans-serif" font-size="20" font-weight="700" text-anchor="middle" fill="#fff">$</text>';

// The login still ends when Deriv's token expires; logging out also removes the saved copy.
const KEEP_LOGIN = `<script>(function(){var K=['auth_info','deriv_accounts'],S='dollars_session';try{
var saved=JSON.parse(localStorage.getItem(S)||'null');
if(saved&&!sessionStorage.getItem('auth_info')){var a=JSON.parse(saved.auth_info||'null');
if(a&&a.expires_at>Date.now())K.forEach(function(k){if(saved[k])sessionStorage.setItem(k,saved[k])});else localStorage.removeItem(S)}
var keep=function(){try{if(!sessionStorage.getItem('auth_info'))return localStorage.removeItem(S);var o={};
K.forEach(function(k){o[k]=sessionStorage.getItem(k)});localStorage.setItem(S,JSON.stringify(o))}catch(e){}};
addEventListener('pagehide',keep);document.addEventListener('visibilitychange',keep);setInterval(function(){
if(sessionStorage.getItem('auth_info'))keep()},5000)}catch(e){}})();</script>`;

function applyBrand(work) {
  const folder = path.join(work, 'src/components/layout/app-logo');
  fs.writeFileSync(
    path.join(folder, 'BrandLogo.tsx'),
    `export const BrandLogo = ({ width = 120, height = 32, className = '' }: { width?: number; height?: number; fill?: string; className?: string }) => (
    <svg width={width} height={height} viewBox='0 0 120 32' className={className} aria-label='Dollars'>
        ${ICON.replace('font-family', 'fontFamily').replace('font-size', 'fontSize').replace('font-weight', 'fontWeight').replace('text-anchor', 'textAnchor')}
        <text x='38' y='23' fontFamily='Arial,sans-serif' fontSize='20' fontWeight='700' fill='#16a34a'>Dollars</text>
    </svg>
);
`
  );
  const logoPath = path.join(folder, 'index.tsx');
  const logo = fs.readFileSync(logoPath, 'utf8');
  const gate = 'if (!isDesktop) return null;';
  if (!logo.includes(gate)) throw new Error('Logo patch target not found');
  // Show the logo on phones too.
  fs.writeFileSync(logoPath, logo.replace(gate, 'void isDesktop;'));
}

function brandPage(dist) {
  fs.writeFileSync(path.join(dist, 'dollars.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${ICON}</svg>`);
  const file = path.join(dist, 'index.html');
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/<title>[^<]*<\/title>/, '<title>Dollars</title>').replace(/<link[^>]+rel="[^"]*icon[^"]*"[^>]*>/g, '');
  if (!html.includes('<head>')) throw new Error('No <head> in dist/index.html');
  html = html.replace('<head>', () => '<head><link rel="icon" href="/dollars.svg">' + KEEP_LOGIN);
  fs.writeFileSync(file, html);
}

module.exports = { applyBrand, brandPage };
