import Avatar from "@material-ui/core/Avatar";
import Markdown from "markdown-to-jsx";
import React from "react";

import { makeStyles } from "@material-ui/core/styles";

const elements = [
	"a",
	"abbr",
	"address",
	"area",
	"article",
	"aside",
	"audio",
	"b",
	"base",
	"bdi",
	"bdo",
	"big",
	"blockquote",
	"body",
	"br",
	"button",
	"canvas",
	"caption",
	"cite",
	"code",
	"col",
	"colgroup",
	"data",
	"datalist",
	"dd",
	"del",
	"details",
	"dfn",
	"dialog",
	"div",
	"dl",
	"dt",
	"em",
	"embed",
	"fieldset",
	"figcaption",
	"figure",
	"footer",
	"form",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"head",
	"header",
	"hgroup",
	"hr",
	"html",
	"i",
	"iframe",
	"img",
	"input",
	"ins",
	"kbd",
	"keygen",
	"label",
	"legend",
	"li",
	"link",
	"main",
	"map",
	"mark",
	"marquee",
	"menu",
	"menuitem",
	"meta",
	"meter",
	"nav",
	"noscript",
	"object",
	"ol",
	"optgroup",
	"option",
	"output",
	"p",
	"param",
	"picture",
	"pre",
	"progress",
	"q",
	"rp",
	"rt",
	"ruby",
	"s",
	"samp",
	"script",
	"section",
	"select",
	"small",
	"source",
	"span",
	"strong",
	"style",
	"sub",
	"summary",
	"sup",
	"table",
	"tbody",
	"td",
	"textarea",
	"tfoot",
	"th",
	"thead",
	"time",
	"title",
	"tr",
	"track",
	"u",
	"ul",
	"var",
	"video",
	"wbr",

	// SVG
	"circle",
	"clipPath",
	"defs",
	"ellipse",
	"foreignObject",
	"g",
	"image",
	"line",
	"linearGradient",
	"marker",
	"mask",
	"path",
	"pattern",
	"polygon",
	"polyline",
	"radialGradient",
	"rect",
	"stop",
	"svg",
	"text",
	"tspan",
];

const allowedElements = ["a", "b", "strong", "em", "u", "code", "del"];

const useStyles = makeStyles((theme) => ({
	link: {
		color: (theme.palette?.type || theme.mode) === "dark" ? "#21c063" : "#027eb5",
		textDecoration: "underline",
		wordBreak: "break-word",
		"&:hover": {
			color: (theme.palette?.type || theme.mode) === "dark" ? "#25d366" : "#015b82",
			textDecoration: "underline",
		},
	},
}));

const CustomLink = ({ children, ...props }) => {
	const classes = useStyles();
	return (
		<a {...props} className={classes.link} target="_blank" rel="noopener noreferrer">
			{children}
		</a>
	);
};

const formatWhatsAppLine = (line, sharedTokens) => {
	const isRoot = !sharedTokens;
	const tokens = sharedTokens || [];
	const applyRule = (str, delim, wrapper) => {
		const escDelim = delim === "*" ? "\\*" : delim;
		const strictRe = new RegExp(
			`(^|[^A-Za-z0-9ÁÉÍÓÚáéíóúÑñÜü_])${escDelim}(?!\\s)([^${escDelim}\\n]*?\\S)${escDelim}(?![A-Za-z0-9ÁÉÍÓÚáéíóúÑñÜü_])`,
			"g"
		);
		return str.replace(strictRe, (_, prefix, inner) => {
			const idx = tokens.length;
			tokens.push("");
			// Formatear de forma recursiva compartiendo tokens (ej. *_texto_* o _a *b* c_)
			const formattedInner = formatWhatsAppLine(inner, tokens);
			tokens[idx] = `${wrapper}${formattedInner}${wrapper}`;
			return `${prefix}@@WA${idx}@@`;
		});
	};

	let processed = line;
	processed = applyRule(processed, "*", "**");
	processed = applyRule(processed, "_", "_");
	processed = applyRule(processed, "~", "~~");
	// Escapar cualquier *, _ o ~ suelto (ej. contraseñas como SYCompany*9533 o correos con _)
	processed = processed.replace(/([*_~])/g, "\\$1");

	if (isRoot) {
		while (/@@WA(\d+)@@/.test(processed)) {
			processed = processed.replace(/@@WA(\d+)@@/g, (_, idx) => tokens[Number(idx)]);
		}
	}
	return processed;
};

const formatWhatsAppToMarkdown = (text) => {
	if (typeof text !== "string" || !text) return text;
	return text.split("\n").map((line) => formatWhatsAppLine(line)).join("\n");
};

const MarkdownWrapper = ({ children, message }) => {
	let type = message?.mediaType;
	// PARCHE BASE 1.3 - SE OCULTA DEPURACION
	/* console.log('type', type) */
	if (children) {
		children = formatWhatsAppToMarkdown(children);
	}

	const options = React.useMemo(() => {
		const markdownOptions = {
			disableParsingRawHTML: true,
			forceInline: true,
			overrides: {
				a: { component: CustomLink },
			},
		};

		elements.forEach(element => {
			if (!allowedElements.includes(element)) {
				markdownOptions.overrides[element] = el => el.children || null;
			}
		});

		return markdownOptions;
	}, []);

	if (!children) return null;
	const regex = /(?<=FN:)(.*)(?=\n)|(?<=TEL;.*:)(.*)(?=\n)/g;

	// Executar a expressão regular na string do vCard
	const matches = children.match(regex);

	// Extrair o nome e o número de telefone
	const contact = matches ? matches[0] : '';
	const number = matches ? matches[1] : '';
	const vcardStyle = {
		backgroundColor: 'rgb(74 222 128)',
		border: '1.5px solid green',
		borderRadius: '4px',
		width: '300px',
		display: 'flex',
		alignItems: 'center',
		padding: '5px 0',
	};

	const avatar = {
		marginLeft: '10px',
	};

	const infoStyle = {
		marginLeft: '10px',
	};
	const p = {
		margin: '2px',
	}


	if (type === 'contactMessage') {
		return (
			<div style={vcardStyle}>
				<Avatar style={avatar} src={message?.contact?.profilePicUrl} alt={contact || "Foto de contacto"} />
				<div style={infoStyle}>
					<p style={p}><strong>Nome:</strong> {contact}</p>
					<p style={p}><strong>Número:</strong> {number}</p>
				</div>
			</div>
		)
	}
	return <Markdown options={options}>{children}</Markdown>;
};

export default React.memo(MarkdownWrapper);
