#!/usr/bin/env python3
"""
Cortes do Graça Cast: do link do YouTube aos vídeos verticais (9:16) com legenda.

Etapas (cada uma pode ser rodada sozinha):
  baixar      baixa o episódio do YouTube           -> episodios/<id>/video.mp4
  transcrever transcreve com palavras e tempos      -> transcricao.json / transcricao.txt
  sugerir     a IA (Claude) escolhe os melhores trechos -> cortes.json
  renderizar  gera os vídeos verticais legendados   -> episodios/<id>/cortes/*.mp4
  tudo        faz tudo acima em sequência

Exemplos:
  python cortes.py tudo "https://www.youtube.com/watch?v=XXXX" --qtd 6
  python cortes.py renderizar episodios/XXXX --modo recorte
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import unicodedata
from pathlib import Path

AQUI = Path(__file__).resolve().parent
PASTA_EPISODIOS = AQUI / "episodios"
LARGURA, ALTURA = 1080, 1920


# ----------------------------------------------------------------- utilidades
def falhar(msg: str) -> None:
    print(f"\n[erro] {msg}", file=sys.stderr)
    sys.exit(1)


def exigir_ffmpeg() -> None:
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        falhar("ffmpeg não encontrado. Instale (veja o LEIA-ME.md) e tente de novo.")


def tempo_para_seg(valor) -> float:
    """Aceita 75, "75.5", "1:15", "01:02:03.5"."""
    if isinstance(valor, (int, float)):
        return float(valor)
    partes = [float(p) for p in str(valor).strip().split(":")]
    seg = 0.0
    for p in partes:
        seg = seg * 60 + p
    return seg


def seg_para_mmss(s: float) -> str:
    s = int(round(s))
    h, resto = divmod(s, 3600)
    m, s = divmod(resto, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def seg_para_ass(s: float) -> str:
    s = max(0.0, s)
    cs = int(round(s * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    seg, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{seg:02d}.{cs:02d}"


def nome_arquivo(texto: str, limite: int = 50) -> str:
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-zA-Z0-9]+", "-", t).strip("-").lower()
    return (t[:limite].rstrip("-")) or "corte"


def resolver_pasta(alvo: str) -> Path:
    p = Path(alvo)
    if p.is_dir():
        return p.resolve()
    if (PASTA_EPISODIOS / alvo).is_dir():
        return (PASTA_EPISODIOS / alvo).resolve()
    falhar(f"pasta do episódio não encontrada: {alvo}")
    raise SystemExit


def medir_video(caminho: Path) -> tuple[int, int, float]:
    saida = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height:format=duration",
         "-of", "json", str(caminho)],
        capture_output=True, text=True, check=True,
    ).stdout
    info = json.loads(saida)
    st = info["streams"][0]
    return int(st["width"]), int(st["height"]), float(info["format"]["duration"])


# --------------------------------------------------------------------- baixar
def baixar(url: str) -> Path:
    try:
        import yt_dlp  # type: ignore
    except ImportError:
        falhar("falta o yt-dlp. Rode: pip install -r requirements.txt")
    exigir_ffmpeg()

    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True}) as ydl:
        info = ydl.extract_info(url, download=False)
    vid = info["id"]
    pasta = PASTA_EPISODIOS / vid
    pasta.mkdir(parents=True, exist_ok=True)
    destino = pasta / "video.mp4"

    (pasta / "info.json").write_text(json.dumps({
        "id": vid,
        "titulo": info.get("title"),
        "canal": info.get("channel"),
        "url": info.get("webpage_url", url),
        "duracao": info.get("duration"),
        "descricao": info.get("description", ""),
    }, ensure_ascii=False, indent=2), encoding="utf-8")

    if destino.exists():
        print(f"[baixar] já baixado: {destino}")
        return pasta

    print(f"[baixar] {info.get('title')}  ({seg_para_mmss(info.get('duration') or 0)})")
    opcoes = {
        "format": "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
        "merge_output_format": "mp4",
        "outtmpl": str(pasta / "video.%(ext)s"),
        "noplaylist": True,
    }
    with yt_dlp.YoutubeDL(opcoes) as ydl:
        ydl.download([url])
    if not destino.exists():
        falhar("o download terminou mas o video.mp4 não apareceu na pasta.")
    print(f"[baixar] ok -> {destino}")
    return pasta


# ---------------------------------------------------------------- transcrever
def transcrever(pasta: Path, modelo: str = "small", forcar: bool = False) -> Path:
    arq_json = pasta / "transcricao.json"
    if arq_json.exists() and not forcar:
        print(f"[transcrever] já existe: {arq_json}")
        return arq_json
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError:
        falhar("falta o faster-whisper. Rode: pip install -r requirements.txt")

    video = pasta / "video.mp4"
    if not video.exists():
        falhar(f"não achei {video}")

    print(f"[transcrever] modelo '{modelo}' (a 1ª vez baixa o modelo; demora um pouco)…")
    try:
        import torch  # type: ignore
        dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        dispositivo = "cpu"
    m = WhisperModel(modelo, device=dispositivo,
                     compute_type="float16" if dispositivo == "cuda" else "int8")
    segmentos, _ = m.transcribe(
        str(video), language="pt", word_timestamps=True,
        vad_filter=True, beam_size=5,
    )

    resultado = []
    total = medir_video(video)[2]
    for seg in segmentos:
        palavras = [
            {"p": w.word.strip(), "i": round(w.start, 2), "f": round(w.end, 2)}
            for w in (seg.words or []) if w.word.strip()
        ]
        resultado.append({
            "i": round(seg.start, 2), "f": round(seg.end, 2),
            "texto": seg.text.strip(), "palavras": palavras,
        })
        print(f"\r[transcrever] {seg_para_mmss(seg.end)} / {seg_para_mmss(total)}", end="", flush=True)
    print()

    arq_json.write_text(json.dumps(resultado, ensure_ascii=False), encoding="utf-8")
    (pasta / "transcricao.txt").write_text(
        "\n".join(f"[{seg_para_mmss(s['i'])}] {s['texto']}" for s in resultado),
        encoding="utf-8",
    )
    print(f"[transcrever] ok -> {arq_json}")
    return arq_json


def carregar_palavras(pasta: Path) -> list[dict]:
    arq = pasta / "transcricao.json"
    if not arq.exists():
        falhar(f"não achei {arq}. Rode a etapa 'transcrever' antes.")
    segs = json.loads(arq.read_text(encoding="utf-8"))
    return [w for s in segs for w in s["palavras"]]


# -------------------------------------------------------------------- sugerir
PROMPT_SUGERIR = """Você é editor de cortes do Graça Cast, o podcast da igreja Graça e Vida.
Abaixo está a transcrição de um episódio, com o tempo de início de cada trecho.

Escolha os {qtd} melhores momentos para virar cortes verticais (Reels, Shorts, TikTok).
Um bom corte:
- se entende sozinho, sem o resto do episódio, e começa já com uma frase forte (nada de "então, como eu ia dizendo");
- tem uma ideia completa: termina num fechamento, não no meio de um raciocínio;
- tem entre {minimo} e {maximo} segundos;
- traz algo que edifica, emociona, provoca reflexão ou gera identificação (testemunho, ensino bíblico claro, frase marcante, humor saudável).
Não sobreponha cortes. Prefira trechos com uma pessoa falando de forma contínua.

Para cada corte, devolva:
- inicio e fim no formato mm:ss (ou h:mm:ss), usando os tempos da transcrição;
- titulo: curto, para o nome do arquivo;
- gancho: frase de até 45 caracteres que vai em cima do vídeo e prende a atenção nos primeiros segundos;
- legenda_post: texto para a publicação (2 a 4 linhas, tom acolhedor, termine com um convite para ouvir o episódio completo) e 3 a 5 hashtags;
- motivo: em uma linha, por que esse trecho funciona.

Título do episódio: {titulo}

TRANSCRIÇÃO:
{transcricao}
"""

ESQUEMA_CORTES = {
    "type": "object",
    "properties": {
        "cortes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "inicio": {"type": "string"},
                    "fim": {"type": "string"},
                    "titulo": {"type": "string"},
                    "gancho": {"type": "string"},
                    "legenda_post": {"type": "string"},
                    "motivo": {"type": "string"},
                },
                "required": ["inicio", "fim", "titulo", "gancho", "legenda_post", "motivo"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["cortes"],
    "additionalProperties": False,
}


def sugerir(pasta: Path, qtd: int = 5, minimo: int = 30, maximo: int = 90) -> Path:
    try:
        import anthropic  # type: ignore
    except ImportError:
        falhar("falta o pacote anthropic. Rode: pip install -r requirements.txt")
    txt = pasta / "transcricao.txt"
    if not txt.exists():
        falhar(f"não achei {txt}. Rode a etapa 'transcrever' antes.")
    info_arq = pasta / "info.json"
    titulo = json.loads(info_arq.read_text(encoding="utf-8")).get("titulo", "") if info_arq.exists() else ""

    print(f"[sugerir] pedindo {qtd} cortes à IA…")
    client = anthropic.Anthropic()
    resposta = client.beta.messages.create(
        model="claude-opus-5-5",
        max_tokens=16000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={
            "effort": "high",
            "format": {"type": "json_schema", "schema": ESQUEMA_CORTES},
        },
        messages=[{
            "role": "user",
            "content": PROMPT_SUGERIR.format(
                qtd=qtd, minimo=minimo, maximo=maximo, titulo=titulo,
                transcricao=txt.read_text(encoding="utf-8"),
            ),
        }],
    )
    if resposta.stop_reason == "refusal":
        falhar("a IA recusou o pedido. Escreva o cortes.json à mão (veja cortes-exemplo.json).")
    if resposta.stop_reason == "max_tokens":
        falhar("a resposta da IA veio cortada. Tente com --qtd menor.")
    texto = next(b.text for b in resposta.content if b.type == "text")
    cortes = json.loads(texto)["cortes"]

    destino = pasta / "cortes.json"
    destino.write_text(json.dumps(cortes, ensure_ascii=False, indent=2), encoding="utf-8")
    for n, c in enumerate(cortes, 1):
        print(f"  {n}. [{c['inicio']} - {c['fim']}] {c['gancho']}")
    print(f"[sugerir] ok -> {destino}  (revise/edite à vontade antes de renderizar)")
    return destino


# ------------------------------------------------------------------ legendas
def esc_ass(t: str) -> str:
    return t.replace("\\", "").replace("{", "(").replace("}", ")").replace("\n", " ")


def quebrar_gancho(texto: str, max_linha: int = 22) -> str:
    linhas, atual = [], ""
    for p in texto.split():
        if atual and len(atual) + 1 + len(p) > max_linha:
            linhas.append(atual)
            atual = p
        else:
            atual = f"{atual} {p}".strip()
    if atual:
        linhas.append(atual)
    return r"\N".join(esc_ass(l) for l in linhas)


def agrupar(palavras: list[dict], max_palavras: int = 3, max_chars: int = 18) -> list[list[dict]]:
    grupos, atual = [], []
    for w in palavras:
        texto_atual = " ".join(x["p"] for x in atual)
        pausa = atual and w["i"] - atual[-1]["f"] > 0.6
        if atual and (len(atual) >= max_palavras or len(texto_atual) + 1 + len(w["p"]) > max_chars or pausa):
            grupos.append(atual)
            atual = []
        atual.append(w)
        if re.search(r"[.!?…]$", w["p"]):
            grupos.append(atual)
            atual = []
    if atual:
        grupos.append(atual)
    return grupos


def montar_ass(palavras: list[dict], duracao: float, gancho: str, fonte: str,
               cor_destaque: str, maiusculas: bool, posicao_legenda: float) -> str:
    # cores ASS em &HBBGGRR
    r, g, b = cor_destaque[1:3], cor_destaque[3:5], cor_destaque[5:7]
    destaque = f"&H00{b}{g}{r}".upper()
    margem_legenda = int(ALTURA * (1 - posicao_legenda))

    linhas = [
        "[Script Info]", "ScriptType: v4.00+",
        f"PlayResX: {LARGURA}", f"PlayResY: {ALTURA}",
        "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
        "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Legenda,{fonte},86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,"
        f"-1,0,0,0,100,100,0,0,1,7,3,2,60,60,{margem_legenda},1",
        f"Style: Gancho,{fonte},68,&H00FFFFFF,&H00FFFFFF,&H00000000,&HB4000000,"
        f"-1,0,0,0,100,100,0,0,3,22,0,8,90,90,170,1",
        "", "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    if gancho:
        linhas.append(f"Dialogue: 1,{seg_para_ass(0)},{seg_para_ass(duracao)},Gancho,,0,0,0,,"
                      f"{quebrar_gancho(gancho.upper() if maiusculas else gancho)}")

    grupos = agrupar(palavras)
    for gi, grupo in enumerate(grupos):
        prox = grupos[gi + 1][0]["i"] if gi + 1 < len(grupos) else duracao
        fim_grupo = min(grupo[-1]["f"] + 0.25, prox)
        for wi, w in enumerate(grupo):
            ini = w["i"]
            fim = grupo[wi + 1]["i"] if wi + 1 < len(grupo) else fim_grupo
            if fim <= ini:
                continue
            partes = []
            for xi, x in enumerate(grupo):
                t = esc_ass(x["p"].upper() if maiusculas else x["p"])
                partes.append(r"{\c" + destaque + r"&\fscx108\fscy108}" + t + r"{\r}" if xi == wi else t)
            entrada = r"{\fad(60,0)}" if wi == 0 else ""
            linhas.append(f"Dialogue: 0,{seg_para_ass(ini)},{seg_para_ass(fim)},Legenda,,0,0,0,,"
                          + entrada + " ".join(partes))
    return "\n".join(linhas) + "\n"


# ---------------------------------------------------------------- enquadrar
def detectar_foco(video: Path, inicio: float, fim: float) -> float | None:
    """Posição horizontal (0 a 1) média dos rostos no trecho. Precisa de opencv."""
    try:
        import cv2  # type: ignore
    except ImportError:
        return None
    cascata = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    cap = cv2.VideoCapture(str(video))
    centros = []
    amostras = 12
    for k in range(amostras):
        t = inicio + (fim - inicio) * (k + 0.5) / amostras
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, quadro = cap.read()
        if not ok:
            continue
        cinza = cv2.cvtColor(quadro, cv2.COLOR_BGR2GRAY)
        rostos = cascata.detectMultiScale(cinza, 1.1, 6, minSize=(cinza.shape[0] // 10,) * 2)
        if len(rostos):
            x, y, w, h = max(rostos, key=lambda r: r[2] * r[3])  # o maior rosto
            centros.append((x + w / 2) / quadro.shape[1])
    cap.release()
    if not centros:
        return None
    centros.sort()
    return centros[len(centros) // 2]


def filtro_video(modo: str, w: int, h: int, foco: float) -> str:
    if modo == "recorte":
        cw = min(w, int(h * 9 / 16) // 2 * 2)
        x = int(max(0, min(w - cw, foco * w - cw / 2)))
        return f"[0:v]crop={cw}:{h}:{x}:0,scale={LARGURA}:{ALTURA},setsar=1[base]"
    # desfoque: vídeo inteiro no meio, fundo com o próprio vídeo ampliado e desfocado
    return (
        f"[0:v]split=2[a][b];"
        f"[a]scale={LARGURA}:{ALTURA}:force_original_aspect_ratio=increase,"
        f"crop={LARGURA}:{ALTURA},boxblur=28:2,eq=brightness=-0.12[fundo];"
        f"[b]scale={LARGURA}:-2[frente];"
        f"[fundo][frente]overlay=(W-w)/2:(H-h)/2-80,setsar=1[base]"
    )


# ---------------------------------------------------------------- renderizar
def renderizar(pasta: Path, modo: str = "desfoque", fonte: str = "Montserrat ExtraBold",
               cor: str = "#FFD400", maiusculas: bool = True, posicao_legenda: float = 0.72,
               logo: str | None = None, so: list[int] | None = None) -> list[Path]:
    exigir_ffmpeg()
    video = pasta / "video.mp4"
    arq_cortes = pasta / "cortes.json"
    if not video.exists():
        falhar(f"não achei {video}")
    if not arq_cortes.exists():
        falhar(f"não achei {arq_cortes}. Rode 'sugerir' ou escreva à mão (veja cortes-exemplo.json).")

    cortes = json.loads(arq_cortes.read_text(encoding="utf-8"))
    palavras = carregar_palavras(pasta) if (pasta / "transcricao.json").exists() else []
    if not palavras:
        print("[renderizar] sem transcrição: os cortes sairão sem legenda.")
    w, h, total = medir_video(video)
    saida_dir = pasta / "cortes"
    saida_dir.mkdir(exist_ok=True)
    feitos = []

    for n, c in enumerate(cortes, 1):
        if so and n not in so:
            continue
        ini, fim = tempo_para_seg(c["inicio"]), tempo_para_seg(c["fim"])
        # encosta início/fim nas palavras para não cortar ninguém no meio
        dentro = [x for x in palavras if x["f"] > ini - 0.3 and x["i"] < fim + 0.3]
        if dentro:
            ini = max(0.0, dentro[0]["i"] - 0.15)
            fim = min(total, dentro[-1]["f"] + 0.35)
        fim = min(fim, total)
        if fim - ini < 3:
            print(f"  [{n}] pulado: trecho curto demais ({c['inicio']} - {c['fim']})")
            continue
        dur = fim - ini

        foco = c.get("foco")
        if foco is None and modo == "recorte":
            foco = detectar_foco(video, ini, fim)
        foco = 0.5 if foco is None else float(foco)
        modo_corte = c.get("modo", modo)

        rel = [{"p": x["p"], "i": max(0.0, x["i"] - ini), "f": min(dur, x["f"] - ini)} for x in dentro]
        nome = f"{n:02d}-{nome_arquivo(c.get('titulo') or c.get('gancho') or 'corte')}"
        ass = saida_dir / f"{nome}.ass"
        ass.write_text(montar_ass(rel, dur, c.get("gancho", ""), fonte, cor, maiusculas, posicao_legenda),
                       encoding="utf-8")

        filtro = filtro_video(modo_corte, w, h, foco)
        entradas = ["-ss", f"{ini:.3f}", "-t", f"{dur:.3f}", "-i", str(video)]
        if logo:
            entradas += ["-i", str(Path(logo).resolve())]
            filtro += (f";[1:v]scale=170:-1,format=rgba,colorchannelmixer=aa=0.9[lg];"
                       f"[base][lg]overlay=W-w-50:H-h-60[base2]")
            ultimo = "base2"
        else:
            ultimo = "base"
        # o .ass é passado pelo nome relativo (rodando dentro da pasta), o que evita
        # problemas de caminho com "C:\" no Windows
        filtro += f";[{ultimo}]subtitles={ass.name}[saida]"

        mp4 = saida_dir / f"{nome}.mp4"
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-stats", *entradas,
               "-filter_complex", filtro, "-map", "[saida]", "-map", "0:a:0?",
               "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
               "-r", "30", "-c:a", "aac", "-b:a", "160k", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
               "-movflags", "+faststart", mp4.name]
        print(f"  [{n}] {seg_para_mmss(ini)}-{seg_para_mmss(fim)} ({dur:.0f}s) {modo_corte} -> {mp4.name}")
        r = subprocess.run(cmd, cwd=saida_dir)
        if r.returncode != 0:
            print(f"  [{n}] falhou no ffmpeg (código {r.returncode})")
            continue
        if c.get("legenda_post"):
            (saida_dir / f"{nome}.txt").write_text(c["legenda_post"], encoding="utf-8")
        feitos.append(mp4)

    print(f"[renderizar] {len(feitos)} corte(s) prontos em {saida_dir}")
    return feitos


# ------------------------------------------------------------------------ cli
def main() -> None:
    ap = argparse.ArgumentParser(description="Cortes verticais do Graça Cast a partir do YouTube.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def opcoes_render(p):
        p.add_argument("--modo", choices=["desfoque", "recorte"], default="desfoque",
                       help="desfoque: vídeo inteiro com fundo desfocado (padrão). "
                            "recorte: tela cheia, enquadrando quem fala.")
        p.add_argument("--fonte", default="Montserrat ExtraBold", help="fonte da legenda (instalada no PC)")
        p.add_argument("--cor", default="#FFD400", help="cor da palavra em destaque (#RRGGBB)")
        p.add_argument("--sem-maiusculas", action="store_true", help="legenda sem caixa alta")
        p.add_argument("--altura-legenda", type=float, default=0.72,
                       help="altura da legenda na tela, de 0 (topo) a 1 (base). Padrão 0.72")
        p.add_argument("--logo", help="PNG do logo para colocar no canto")

    p = sub.add_parser("baixar", help="baixa o episódio")
    p.add_argument("url")

    p = sub.add_parser("transcrever", help="transcreve o episódio")
    p.add_argument("pasta")
    p.add_argument("--modelo", default="small", help="tiny, base, small, medium, large-v3")
    p.add_argument("--forcar", action="store_true")

    p = sub.add_parser("sugerir", help="a IA escolhe os cortes")
    p.add_argument("pasta")
    p.add_argument("--qtd", type=int, default=5)
    p.add_argument("--min", type=int, default=30)
    p.add_argument("--max", type=int, default=90)

    p = sub.add_parser("renderizar", help="gera os vídeos verticais")
    p.add_argument("pasta")
    p.add_argument("--so", help="só estes cortes, ex.: 1,3")
    opcoes_render(p)

    p = sub.add_parser("tudo", help="baixar + transcrever + sugerir + renderizar")
    p.add_argument("url")
    p.add_argument("--modelo", default="small")
    p.add_argument("--qtd", type=int, default=5)
    p.add_argument("--min", type=int, default=30)
    p.add_argument("--max", type=int, default=90)
    opcoes_render(p)

    a = ap.parse_args()
    render_kw = {}
    if a.cmd in ("renderizar", "tudo"):
        render_kw = dict(modo=a.modo, fonte=a.fonte, cor=a.cor, maiusculas=not a.sem_maiusculas,
                         posicao_legenda=a.altura_legenda, logo=a.logo)

    if a.cmd == "baixar":
        baixar(a.url)
    elif a.cmd == "transcrever":
        transcrever(resolver_pasta(a.pasta), a.modelo, a.forcar)
    elif a.cmd == "sugerir":
        sugerir(resolver_pasta(a.pasta), a.qtd, a.min, a.max)
    elif a.cmd == "renderizar":
        so = [int(x) for x in a.so.split(",")] if a.so else None
        renderizar(resolver_pasta(a.pasta), so=so, **render_kw)
    elif a.cmd == "tudo":
        pasta = baixar(a.url)
        transcrever(pasta, a.modelo)
        if (pasta / "cortes.json").exists():
            print("[sugerir] cortes.json já existe; mantendo o seu (apague-o para pedir novos à IA).")
        else:
            sugerir(pasta, a.qtd, a.min, a.max)
        renderizar(pasta, **render_kw)


if __name__ == "__main__":
    main()
