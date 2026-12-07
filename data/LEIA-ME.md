# Conteúdo do Data Valley

Tudo o que é texto ou configuração de cena fica aqui. O `script.js` só lê.
Abra o projeto por um servidor local (`http://`), não direto pelo arquivo.

## cenas/*.json — uma cena jogável

| campo | o que é |
|---|---|
| `id` | nome da cena |
| `protagonista` | `ALEX` ou `EDUARDO` |
| `arte` | SVG de fundo (na pasta do projeto) |
| `recorte` | opcional: área da arte usada (`x y largura altura`, como um viewBox) |
| `cameras` | enquadramentos com nome: `escala` (1 = cena inteira) e `origem` (ponto que fica fixo no zoom, em % da arte) |
| `camera_inicial` | câmera usada enquanto a arte carrega |
| `inicio` | id da primeira fala |
| `falas` | lista de falas |

Cada fala: `id`, `quem` (rótulo do remetente), `tipo` (`message`, `system`, `thought`),
`texto`, `camera` (nome de uma câmera da cena) e `proximo` (id da próxima fala;
`@escolha` leva à tela de decisão).

Trocar de câmera entre duas falas gera um movimento suave (1,45 s).

## escolhas.json
Opções por protagonista (`chave`, `titulo`, `detalhe`) e a `consequencia` de cada uma
(`manchete`, `base`, `topo`, `impactos` = pares `[indicador, seta]`).

## comum.json
`rotulos` das telas, itens do `menu` e andares da `hierarquia`.

## abertura.json
`tempos` da abertura (ms desde o início) e `camadas` que o SVG da abertura precisa ter.

## Pontos clicáveis (`pontos` na cena)

Cada ponto: `id`, `alvo` (id de um grupo do SVG, ex. `#coffee-cup`), `rotulo`
(lido por leitores de tela), `fala` (`quem`, `texto`, `tipo` opcional),
`pista` (opcional), `camera` (opcional) e `marcador: "pai"` (desenha o destaque
no grupo pai, útil quando o alvo pisca).

`para_decidir.requer` lista as pistas necessárias para seguir para a escolha;
`para_decidir.aviso` é a mensagem mostrada quando faltam pistas.
O alvo precisa estar dentro da área visível da cena.
