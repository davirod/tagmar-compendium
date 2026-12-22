"""Arquivos da extensão "Compendium: Busca" do Fantasy Grounds (usada por 14_fg_compendium.py)."""

EXTENSION_XML = """<?xml version="1.0" encoding="utf-8"?>
<root version="3.0">
	<properties>
		<name>Tagmar: Compendium - Busca</name>
		<version>{versao}</version>
		<author>Compendium de Tagmar</author>
		<description>Busca por texto, com tolerância a erro de digitação, nos verbetes do módulo Tagmar: Compendium. Comandos /compendium e /mapa.</description>
		<loadorder>60</loadorder>
		<ruleset>
			<name>Tagmar</name>
		</ruleset>
	</properties>
	<base>
		<string name="compendium_busca_titulo">Compendium de Tagmar</string>
		<string name="compendium_busca_vazio">Digite um nome ou um assunto…</string>
		<string name="sidebar_tooltip_compendium_busca">Compendium: pesquisar</string>
		<script name="CompendiumIndice" file="scripts/compendium_indice.lua" />
		<script name="CompendiumLugares" file="scripts/compendium_lugares.lua" />
		<script name="CompendiumMapa" file="scripts/compendium_mapa.lua" />
		<script name="CompendiumBusca" file="scripts/compendium_busca.lua" />
		<includefile source="xml/compendium_busca.xml" />
	</base>
</root>
"""

JANELA_XML = """<?xml version="1.0" encoding="utf-8"?>
<root>
	<windowclass name="compendium_busca">
		<frame>utilitybox</frame>
		<placement><size width="580" height="660" /></placement>
		<sizelimits><minimum width="460" height="380" /><dynamic /></sizelimits>
		<minimize>minimized_utility</minimize>
		<script file="scripts/compendium_janela.lua" />
		<sheetdata>
			<windowtitlebar_utilitybox name="title"><resource>compendium_busca_titulo</resource></windowtitlebar_utilitybox>
			<windowmenubar_utilitybox name="menubar" />
			<basicstringc name="consulta">
				<anchored height="22"><top offset="54" /><left offset="34" /><right offset="-34" /></anchored>
				<empty textres="compendium_busca_vazio" />
				<script>
					function onValueChanged()
						window.pesquisar();
					end
					function onEnter()
						window.pesquisar();
						return true;
					end
				</script>
			</basicstringc>
			<stringc_noframe_static name="status">
				<anchored height="20"><top offset="86" /><left offset="30" /><right offset="-30" /></anchored>
				<font>sheetlabel</font>
			</stringc_noframe_static>
			<windowlist name="list">
				<anchored><top offset="112" /><left offset="26" /><right offset="-42" /><bottom offset="-32" /></anchored>
				<class>compendium_busca_item</class>
				<skipempty />
			</windowlist>
			<scrollbar_list />
			<resize_utilitybox />
		</sheetdata>
	</windowclass>

	<windowclass name="compendium_busca_item">
		<margins control="0,0,0,6" />
		<script>
			local sClasse = nil;
			local sCaminho = nil;
			function setData(r)
				sClasse = r.classe;
				sCaminho = r.caminho;
				nome.setValue(r.nome .. "  ·  " .. r.tipo);
				detalhe.setValue(r.trecho);
				link.setValue(sClasse, sCaminho);
			end
			function abrir()
				CompendiumBusca.abrir(sClasse, sCaminho);
			end
		</script>
		<sheetdata>
			<linkcontrol name="link">
				<bounds>2,3,20,20</bounds>
			</linkcontrol>
			<stringc_noframe_static name="nome">
				<anchored height="20"><top offset="2" /><left offset="28" /><right offset="-4" /></anchored>
				<font>sheetlabel</font>
				<script>
					function onClickDown() return true; end
					function onClickRelease() window.abrir(); return true; end
				</script>
			</stringc_noframe_static>
			<stringc_noframe_static name="detalhe">
				<anchored><top offset="22" /><left offset="28" /><right offset="-4" /></anchored>
				<font>sheettext</font>
				<multilinespacing>18</multilinespacing>
				<script>
					function onClickDown() return true; end
					function onClickRelease() window.abrir(); return true; end
				</script>
			</stringc_noframe_static>
		</sheetdata>
	</windowclass>
</root>
"""

JANELA_LUA = r"""-- Janela de busca do Compendium.
function onInit()
	status.setValue(CompendiumBusca.resumo());
	consulta.setFocus();
end

function definir(sTexto)
	consulta.setValue(sTexto or "");
	pesquisar();
end

function pesquisar()
	local sConsulta = consulta.getValue() or "";
	list.closeAll();
	if #(CompendiumBusca.normalizar(sConsulta)) < 2 then
		status.setValue(CompendiumBusca.resumo());
		return;
	end
	local tAchados, nTotal, bAprox = CompendiumBusca.buscar(sConsulta);
	for _, r in ipairs(tAchados) do
		local w = list.createWindow();
		if w then w.setData(r); end
	end
	if nTotal == 0 then
		status.setValue("Nada encontrado. Tente outra palavra.");
	elseif bAprox then
		status.setValue(nTotal .. " por aproximação (não achei a grafia exata)");
	elseif nTotal > #tAchados then
		status.setValue(nTotal .. " encontrados; mostrando os " .. #tAchados .. " mais próximos");
	else
		status.setValue(nTotal .. " encontrados");
	end
end
"""

BUSCA_LUA = r"""-- Busca por texto no índice do Compendium (CompendiumIndice).
local MODULO = "Tagmar - Compendium";
local MAX = 60;
local aReg = nil;

local tSemAcento = {
	["á"]="a",["à"]="a",["â"]="a",["ã"]="a",["ä"]="a",["Á"]="a",["À"]="a",["Â"]="a",["Ã"]="a",["Ä"]="a",
	["é"]="e",["è"]="e",["ê"]="e",["ë"]="e",["É"]="e",["È"]="e",["Ê"]="e",["Ë"]="e",
	["í"]="i",["ì"]="i",["î"]="i",["ï"]="i",["Í"]="i",["Ì"]="i",["Î"]="i",["Ï"]="i",
	["ó"]="o",["ò"]="o",["ô"]="o",["õ"]="o",["ö"]="o",["Ó"]="o",["Ò"]="o",["Ô"]="o",["Õ"]="o",["Ö"]="o",
	["ú"]="u",["ù"]="u",["û"]="u",["ü"]="u",["Ú"]="u",["Ù"]="u",["Û"]="u",["Ü"]="u",
	["ç"]="c",["Ç"]="c",["ñ"]="n",["Ñ"]="n",
};

function normalizar(s)
	s = (s or ""):gsub("[\195][\128-\191]", function(c) return tSemAcento[c] or " "; end);
	s = s:lower():gsub("[^a-z0-9]+", " ");
	return (s:gsub("^ +", ""):gsub(" +$", ""));
end

local function carregar()
	if aReg then return; end
	aReg = {};
	for sLinha in CompendiumIndice.dados():gmatch("[^\n]+") do
		local sClasse, sId, sTipo, sNome, sTrecho, sTexto = sLinha:match("^(.-)\t(.-)\t(.-)\t(.-)\t(.-)\t(.*)$");
		if sClasse then
			local sNomeN = normalizar(sNome);
			local tPalavras = {};
			for p in sNomeN:gmatch("%S+") do
				if #p >= 4 then table.insert(tPalavras, p); end
			end
			table.insert(aReg, {
				classe = sClasse, caminho = sClasse .. "." .. sId .. "@" .. MODULO, tipo = sTipo, nome = sNome,
				trecho = sTrecho, nomeN = sNomeN, palavras = tPalavras, texto = sTexto,
			});
		end
	end
end

function resumo()
	carregar();
	return #aReg .. " verbetes. Busca no nome e no texto; aceita erro de digitação.";
end

-- distância de edição, com corte
local function distancia(a, b, nMax)
	local la, lb = #a, #b;
	if math.abs(la - lb) > nMax then return nMax + 1; end
	local ant = {};
	for j = 0, lb do ant[j] = j; end
	for i = 1, la do
		local atual = { [0] = i };
		local nMenor = i;
		local ca = a:byte(i);
		for j = 1, lb do
			local custo = (ca == b:byte(j)) and 0 or 1;
			local v = math.min(ant[j] + 1, atual[j - 1] + 1, ant[j - 1] + custo);
			atual[j] = v;
			if v < nMenor then nMenor = v; end
		end
		if nMenor > nMax then return nMax + 1; end
		ant = atual;
	end
	return ant[lb];
end

function buscar(sConsulta)
	carregar();
	local sQ = normalizar(sConsulta);
	local tTermos = {};
	for p in sQ:gmatch("%S+") do table.insert(tTermos, p); end
	if #tTermos == 0 then return {}, 0, false; end

	local tAchados = {};
	for _, r in ipairs(aReg) do
		local nPontos = 0;
		local bTodos = true;
		for _, t in ipairs(tTermos) do
			if r.nomeN:find(t, 1, true) then
				nPontos = nPontos + 40;
			elseif r.texto:find(t, 1, true) then
				nPontos = nPontos + 10;
			else
				bTodos = false;
				break;
			end
		end
		if bTodos then
			if r.nomeN == sQ then
				nPontos = nPontos + 200;
			elseif r.nomeN:sub(1, #sQ) == sQ then
				nPontos = nPontos + 80;
			elseif r.nomeN:find(sQ, 1, true) then
				nPontos = nPontos + 30;
			end
			table.insert(tAchados, { r = r, n = nPontos });
		end
	end

	local bAprox = false;
	if #tAchados < 5 then
		-- nada (ou quase nada) com a grafia exata: compara com as palavras dos nomes
		local tJa = {};
		for _, a in ipairs(tAchados) do tJa[a.r] = true; end
		for _, r in ipairs(aReg) do
			if not tJa[r] then
				local nPontos = 0;
				local bTodos = true;
				for _, t in ipairs(tTermos) do
					local nMelhor = 99;
					if #t >= 4 then
						local nMax = (#t <= 6) and 1 or 2;
						for _, p in ipairs(r.palavras) do
							local d = distancia(t, p, nMax);
							if d < nMelhor then nMelhor = d; end
						end
						if nMelhor > nMax then nMelhor = 99; end
					end
					if nMelhor == 99 and r.texto:find(t, 1, true) then nMelhor = 3; end
					if nMelhor == 99 then bTodos = false; break; end
					nPontos = nPontos + 25 - 6 * nMelhor;
				end
				if bTodos then
					-- nome curto que bate inteiro vem antes de nome longo que só contém a palavra
					nPontos = nPontos + 30 / math.max(1, #r.palavras);
					table.insert(tAchados, { r = r, n = nPontos });
					bAprox = true;
				end
			end
		end
	end

	table.sort(tAchados, function(a, b)
		if a.n ~= b.n then return a.n > b.n; end
		return a.r.nomeN < b.r.nomeN;
	end);
	local tSaida = {};
	for i = 1, math.min(MAX, #tAchados) do tSaida[i] = tAchados[i].r; end
	return tSaida, #tAchados, bAprox;
end

function abrir(sClasse, sCaminho)
	if not sClasse or not sCaminho then return; end
	if not DB.findNode(sCaminho) then
		ChatManager.SystemMessage("Compendium: ative o módulo \"Tagmar: Compendium\" em Biblioteca > Módulos para abrir os verbetes.");
		return;
	end
	local w = Interface.openWindow(sClasse, sCaminho);
	-- a janela padrão do verbete é estreita demais para as tabelas: abre maior, sem encolher a de quem já aumentou
	if w and w.getSize and w.setSize then
		local nL, nA = w.getSize();
		if nL and nA and (nL < 560 or nA < 620) then
			w.setSize(math.max(nL, 560), math.max(nA, 620));
		end
	end
end

local function comando(_, sParams)
	local w = Interface.openWindow("compendium_busca", "");
	if w and sParams and sParams ~= "" then
		w.definir(sParams);
	end
end

local function abrirMapa(sComando, sParametros)
	local sQual = normalizar(sParametros or "");
	local sMapa = "image.mundo_conhecido@" .. MODULO;
	if sQual:find("reino") then
		sMapa = "image.mapa-geral@Tagmar - Livro dos Reinos";
	end
	if not DB.findNode(sMapa) then
		ChatManager.SystemMessage("Compendium: mapa não encontrado. Ative o módulo correspondente em Biblioteca > Módulos.");
		return;
	end
	Interface.openWindow("imagewindow", sMapa);
end

function onInit()
	Comm.registerSlashHandler("mapa", abrirMapa);
	Comm.registerSlashHandler("compendium", comando);
	Comm.registerSlashHandler("buscar", comando);
	if DesktopManager and DesktopManager.registerSidebarToolButton then
		DesktopManager.registerSidebarToolButton({
			class = "compendium_busca",
			sIcon = "sidebar_icon_link_library",
			tooltipres = "sidebar_tooltip_compendium_busca",
		});
	end
end
"""

# Os lugares vêm no módulo como peças (tokens) do mapa, porque os marcadores nativos gravados em módulo não são
# desenhados na 5.1.18. Aqui o duplo clique na peça abre o verbete, achado pelo nome dela.
MAPA_LUA = """local tPorNome = {};

function onInit()
	for _,v in ipairs(CompendiumLugares.lista()) do
		tPorNome[v[1]] = v;
	end
	Token.addEventHandler("onDoubleClick", aoClicarDuasVezes);
end

local function doCompendium(token)
	return tPorNome[token.getName() or ""];
end

function aoClicarDuasVezes(token, cImage)
	local node = token.getContainerNode();
	if not node or not DB.getPath(node):find("mundo_conhecido", 1, true) then
		return;
	end
	local v = doCompendium(token);
	if not v then
		return;
	end
	Interface.openWindow(v[2], v[3]);
	if cImage then
		cImage.clearSelectedTokens();
	end
	return true;
end
"""
