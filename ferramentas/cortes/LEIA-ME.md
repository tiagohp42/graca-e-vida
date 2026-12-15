# Cortes do Graça Cast

Esta ferramenta pega o link de um episódio do Graça Cast no YouTube e entrega cortes **verticais (1080×1920)** prontos para Reels, Shorts e TikTok:

- legenda grande, palavra por palavra, com a palavra falada em destaque (amarelo);
- um **gancho** (frase de chamada) no topo do vídeo;
- áudio com volume padronizado para redes sociais;
- um `.txt` ao lado de cada vídeo com a legenda da publicação e as hashtags.

Ela roda **no seu computador**: o YouTube não deixa baixar vídeos de servidores na nuvem.

## Como funciona

```
link do YouTube → baixar → transcrever (Whisper) → IA escolhe os trechos (Claude) → você revisa → vídeos verticais
```

## Instalação (só na primeira vez)

1. **Python 3.10 ou mais novo**: https://www.python.org/downloads/ (no Windows, marque *"Add Python to PATH"*).
2. **ffmpeg**
   - Windows: `winget install Gyan.FFmpeg`
   - Mac: `brew install ffmpeg`
3. **Fonte da legenda**: instale a *Montserrat* (https://fonts.google.com/specimen/Montserrat). Sem ela, o vídeo usa outra fonte do computador. Para usar outra, passe `--fonte "Nome da Fonte"`.
4. Nesta pasta (`ferramentas/cortes`), rode:
   ```
   pip install -r requirements.txt
   ```
5. **Acesso ao Claude**, para a IA escolher os cortes: rode `ant auth login` (login pelo navegador, na conta do Claude Console) **ou** defina a variável `ANTHROPIC_API_KEY` com uma chave criada em https://platform.claude.com. Se preferir não usar a IA, escreva o `cortes.json` à mão (veja abaixo).

## Uso rápido: tudo de uma vez

```
python cortes.py tudo "https://www.youtube.com/watch?v=XXXXXXXXXXX" --qtd 6
```

Os vídeos ficam em `episodios/<id-do-video>/cortes/`.

## Uso passo a passo (recomendado: dá para revisar antes de gerar)

```
python cortes.py baixar "https://www.youtube.com/watch?v=XXXXXXXXXXX"
python cortes.py transcrever XXXXXXXXXXX
python cortes.py sugerir XXXXXXXXXXX --qtd 6
```

Abra `episodios/XXXXXXXXXXX/cortes.json`, ajuste o que quiser (tempos, ganchos, textos) e gere:

```
python cortes.py renderizar XXXXXXXXXXX
python cortes.py renderizar XXXXXXXXXXX --so 2,4      # refaz só os cortes 2 e 4
```

A transcrição completa, com tempos, fica em `transcricao.txt`. Ela serve para achar trechos e montar cortes à mão.

## O arquivo `cortes.json`

Uma lista de cortes. Veja `cortes-exemplo.json`.

| Campo | O que é |
|---|---|
| `inicio`, `fim` | tempo no episódio (`mm:ss` ou `h:mm:ss`). A ferramenta encosta nos limites das palavras para não cortar ninguém no meio da frase |
| `titulo` | nome do arquivo |
| `gancho` | frase no topo do vídeo (deixe `""` para não ter) |
| `legenda_post` | texto da publicação, salvo num `.txt` ao lado do vídeo |
| `modo` *(opcional)* | `desfoque` ou `recorte`, só para este corte |
| `foco` *(opcional)* | no modo `recorte`, a posição de quem fala, de `0` (esquerda) a `1` (direita) |

## Formatos de tela

- `--modo desfoque` (padrão): o vídeo inteiro no meio, com o próprio vídeo ampliado e desfocado no fundo. Aparecem todos os participantes.
- `--modo recorte`: tela cheia, recortando a parte de quem fala. Se você não informar o `foco`, a ferramenta procura o rosto no trecho. Funciona melhor em trechos com câmera numa pessoa só.

## Outras opções

```
--logo img/logo.png        coloca o logo no canto inferior direito
--cor "#FFFFFF"            cor da palavra em destaque
--sem-maiusculas           legenda sem caixa alta
--altura-legenda 0.65      sobe a legenda (0 = topo, 1 = base)
--modelo medium            transcrição mais precisa e mais lenta (padrão: small)
```

Com placa de vídeo NVIDIA, a transcrição é bem mais rápida. Só no processador, um episódio de 1 hora com o modelo `small` leva de 10 a 30 minutos.
