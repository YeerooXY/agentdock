'use strict';
// The LaTeX source of a project's document. It uses only packages that every LaTeX
// installation with XeLaTeX or LuaLaTeX has, and compiles in two passes.
const { toTex, tex, code } = require('./document-markup.cjs');
const { GROUPS, folders, dateText } = require('./project-document.cjs');

const PREAMBLE = String.raw`\usepackage{fontspec}
% Notes print as they are written: no quotes or dashes are replaced.
\defaultfontfeatures[\rmfamily,\sffamily]{}
\setmainfont{lmroman10-regular.otf}[BoldFont=lmroman10-bold.otf,ItalicFont=lmroman10-italic.otf,BoldItalicFont=lmroman10-bolditalic.otf]
\setsansfont{lmsans10-regular.otf}[BoldFont=lmsans10-bold.otf,ItalicFont=lmsans10-oblique.otf,BoldItalicFont=lmsans10-boldoblique.otf]
\setmonofont{lmmono10-regular.otf}[BoldFont=lmmonolt10-bold.otf,ItalicFont=lmmono10-italic.otf]
\usepackage{xcolor,array,longtable,multicol,amssymb}
\definecolor{ink}{HTML}{17233F}
\definecolor{accent}{HTML}{2F5FB3}
\definecolor{quiet}{HTML}{5A6478}
\definecolor{changed}{HTML}{8A4B00}
\definecolor{shade}{HTML}{F1F4F9}
\usepackage{hyperref}
\hypersetup{colorlinks=true,allcolors=accent,bookmarksnumbered=true,pdfdisplaydoctitle=true}
\setlength{\parindent}{0pt}\setlength{\parskip}{6pt plus 2pt minus 1pt}
\setlength{\emergencystretch}{4em}\tolerance=2000 \hbadness=10000 \hfuzz=2pt
\widowpenalty=10000 \clubpenalty=10000 \raggedbottom \AtBeginDocument{\raggedright}
\setlength{\leftmargini}{1.5em}\setlength{\leftmarginii}{1.4em}
\makeatletter
\def\@listi{\leftmargin\leftmargini \topsep 1pt \parsep 3pt \itemsep 0pt}\let\@listI\@listi
\def\@listii{\leftmargin\leftmarginii \labelwidth\leftmarginii \advance\labelwidth-\labelsep \topsep 0pt \parsep 2pt \itemsep 0pt}
\makeatother
\newcommand\code[1]{{\ttfamily\small\hyphenchar\font=-1 #1}}
\newenvironment{codeblock}{\par\addvspace{4pt}\begingroup\ttfamily\footnotesize\setlength{\parskip}{0pt}\raggedright}{\par\endgroup\addvspace{8pt}}
\newcommand\codeline[2]{\par\hangindent=\dimexpr 0.525em*#1+3em\relax\hangafter=1\hspace*{1em}\hspace*{\dimexpr 0.525em*#1\relax}#2\strut}
\newcommand\struck[1]{{\sbox0{#1}\leavevmode\rlap{\rule[0.55ex]{\wd0}{0.5pt}}\usebox0}}
\newcommand\tablerule{\noalign{\vskip 2pt\hrule height 0.6pt\vskip 4pt}}
\setlength{\LTleft}{0pt}\setlength{\LTright}{0pt}\renewcommand\arraystretch{1.25}
\makeatletter
\renewcommand\section{\@startsection{section}{1}{\z@}{-28pt plus -8pt minus -4pt}{6pt}{\sffamily\bfseries\Large\color{ink}\raggedright}}
\newcommand\parthead[1]{\@startsection{subsection}{2}{\z@}{-14pt plus -4pt}{3pt}{\sffamily\bfseries\normalsize\color{ink}\raggedright}*{#1}}
\newcommand\partsubhead[1]{\@startsection{subsubsection}{3}{\z@}{-10pt plus -3pt}{2pt}{\sffamily\small\color{ink}\raggedright}*{#1}}
\renewcommand\@seccntformat[1]{{\color{quiet}\csname the#1\endcsname\hskip 0.7em}}
\newcommand\footer{}
\def\@oddfoot{\sffamily\footnotesize\color{quiet}\footer\hfill\thepage}\let\@evenfoot\@oddfoot
\makeatother
\newcommand\doctitle[2]{{\raggedright\sffamily\bfseries\fontsize{27}{32}\selectfont\color{ink}#1\par}\vspace{4pt}{\sffamily\color{quiet}#2\par}\vspace{6pt}{\color{accent}\hrule height 1.4pt}\vspace{10pt}}
\newcommand\group[1]{\par\addvspace{14pt}{\sffamily\bfseries\large\color{accent}#1\par}\nobreak}
\newcommand\entry[4]{\par\addvspace{3pt}{\setlength{\parskip}{0pt}\hangindent=2.2em\hangafter=1\makebox[2.2em][l]{\sffamily\color{quiet}#1}\hyperref[#3]{\sffamily\bfseries #2}\nobreak\hfill\makebox[2em][r]{\hyperref[#3]{\pageref*{#3}}}\par\nobreak\leftskip=2.2em\rightskip=3.5em plus 1fil\small\color{quiet}#4\par}}
\newcommand\changednote{\par{\sffamily\small\color{changed}The code changed after this was written.\par}}
\newcommand\aside[2]{\par\addvspace{8pt}{\small\raggedright\color{quiet}{\sffamily\bfseries #1}\hskip 0.8em #2\par}}
\newcommand\place[2]{\hyperref[#1]{#2} (page~\pageref*{#1})}
\newcommand\folder[1]{\par\addvspace{8pt}{\sffamily\bfseries\small\raggedright #1\par}\nobreak}
\newcommand\fileentry[2]{\par{\setlength{\parskip}{0pt}\small\raggedright\hangindent=2em\hangafter=1 #1\hskip 0.8em #2\par}}`;

const label = part => `part:${part.number}`;
function partTex(part, { files, single }) {
  const linked = part.links.map(link => `\\place{${label(link)}}{${tex(link.title)}}`).join(', ');
  return [`\\section${single ? '*' : ''}{${tex(part.title)}}\\label{${label(part)}}`, part.changed ? '\\changednote' : '', toTex(part.text),
    linked ? `\\aside{See also}{${linked}}` : '', files && part.files.length ? `\\aside{Files}{${part.files.map(code).join(', ')}}` : ''].filter(Boolean).join('\n\n');
}
function contentsTex(parts) {
  return GROUPS.map(([kind, name]) => {
    const inside = parts.filter(part => part.kind === kind); if (!inside.length) return '';
    return `${name ? `\\group{${name}}\n` : ''}${inside.map(part => `\\entry{${part.number}}{${tex(part.title)}}{${label(part)}}{${tex(part.line)}}`).join('\n')}`;
  }).filter(Boolean).join('\n');
}
function fileIndexTex(parts) {
  const list = folders(parts); if (!list.length) return '';
  return `\\section*{Files}\\addcontentsline{toc}{section}{Files}\nThe numbers name the parts that describe a file.\n\\begin{multicols}{2}\n${list.map(({ folder, files }) => `\\folder{${folder ? code(`${folder}/`) : 'Top folder'}}\n${files.map(file =>
    `\\fileentry{${code(file.name)}}{${file.parts.map(part => `\\hyperref[${label(part)}]{${part.number}}`).join(', ')}}`).join('\n')}`).join('\n')}\n\\end{multicols}`;
}

/** @param doc what documentOf() returns, @param paper 'a4paper' or 'letterpaper' */
function latexDocument(doc, { paper = 'a4paper' } = {}) {
  const single = doc.parts.length === 1, [first, ...rest] = doc.parts, title = tex(doc.name);
  const about = !single && first?.kind === 'overview' ? first : null;
  const body = single ? [partTex(first, { files: doc.files, single })] : [
    // The overview opens the document. The contents follow with one sentence for each part.
    about ? partTex(about, { files: false }) : '', `\\section*{Contents}\n${contentsTex(about ? rest : doc.parts)}\n\\clearpage`,
    ...(about ? rest : doc.parts).map(part => partTex(part, doc)), doc.files ? fileIndexTex(doc.parts) : ''];
  return `% The documentation of ${doc.name.replace(/[\r\n%\\]/g, ' ')}, made by Paddock.
% To make the PDF yourself, run xelatex or lualatex on this file twice.
\\documentclass[11pt,${paper}]{article}
\\usepackage[${paper},top=24mm,bottom=26mm,left=25mm,right=25mm,footskip=12mm]{geometry}
${PREAMBLE}
\\hypersetup{pdftitle={${title} documentation}}
\\renewcommand\\footer{${title} documentation}
\\begin{document}
\\doctitle{${title}}{Documentation, ${dateText(doc.updatedAt)}}
${body.filter(Boolean).join('\n\n')}
\\end{document}
`;
}
module.exports = { latexDocument };
