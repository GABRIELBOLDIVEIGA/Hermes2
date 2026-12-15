# Hermes2 — aquecimento de sessões WAHA

Várias sessões WAHA (engine **GOWS 2026.7.2**) conversando **entre si** com ritmo humano.
Mensagens de qualquer número que não seja uma sessão cadastrada são registradas e **nunca respondidas**.

## Como funciona

Toda mensagem enviada é uma linha de um **roteiro** extraído do `shrek.txt`.
Uma conversa é `par de sessões + roteiro + cursor`. O webhook é só o gatilho:
recebeu → agenda o próximo turno com atraso aleatório. Isso dá diálogo coerente,
fim natural e faz a regra de "ignorar estranhos" cair sozinha — sem par conhecido,
não existe conversa, não existe turno.

```
WAHA --webhook--> WebhookService --> ConversationsService.scheduleNextTurn
                        |                        |
                  remetente não é              BullMQ (delay 1–60 min)
                  sessão? ignora                       |
                                              MessagesProcessor --> WAHA /api/sendText
```

### Regras implementadas

| Regra | Onde |
|---|---|
| Só responde a outras sessões | `webhook.service.ts` → `handleMessage` |
| Janela de envio padrão 07h–21h (por sessão, com timezone) | `common/time-window.ts` |
| Atraso de resposta 1–60 min, configurável por sessão | `conversations.service.ts` → `computeSendAt` |
| Espera de 10–15 min (padrão, configurável) após conectar, nos dois sentidos | `markConnected` + `isEligible` |
| Pares aleatórios rotativos a cada 5 min | `pairing.scheduler.ts` |
| Até 5 conversas por sessão, envios nunca sobrepostos | `presence-lock.service.ts` |
| Sem "digitando…" e sem recibo de leitura | removidos de `waha.service.ts` |
| Fotos e vídeos da galeria intercalados nas conversas | `media/` + `maybeSendMedia` |
| Limite diário em rampa pela idade do chip | `common/ramp.ts` |
| Mídia só a partir de 3 dias de vida do chip | `canSendMedia` |
| Limite diário por sessão | `executeTurn` → `sentTodayCount` |

O aquecimento vale para os **dois lados**: `isEligible` é checado para quem fala
*e* para quem ouve, então ninguém envia para uma sessão recém-conectada.

Fora da janela, o turno não é descartado — é reagendado para a abertura seguinte
com jitter de até 45 min, para as sessões não dispararem todas às 07:00 em ponto.

## Portas

O Hermes2 **convive** com o stack Hermes e com os demais desta máquina, então tem
infraestrutura própria em portas exclusivas. Nada aqui toca em container de produção.

| Serviço | Porta | Observação |
|---|---|---|
| MySQL | `127.0.0.1:3309` | 3306 é do `crm_mysql` |
| Redis | `127.0.0.1:6382` | 6379 é do `chronos-redis` |
| WAHA | `127.0.0.1:3012` | próprio, separado do `hermes_waha:3010` |
| API | `127.0.0.1:3333` | container `hermes2-api` |
| Painel | `127.0.0.1:5175` | container `hermes2-web` (nginx); 5173/5174 já em uso |

O compose usa o project name `hermes2`, então containers, volumes e rede ficam
isolados do stack Hermes. As sessões do WhatsApp são independentes: parear um chip
aqui não interfere no `hermes_waha`.

## Subir

Os cinco serviços rodam em container — backend e painel inclusive.

```bash
cp .env.example .env
```

`WEBHOOK_SECRET` é obrigatório: o compose se recusa a subir sem ele. Troque também
`WAHA_API_KEY` e as senhas do MySQL.

```bash
docker compose up -d --build
```

O container da API aplica as migrações (`prisma migrate deploy`) e carrega os
roteiros no boot. O seed é idempotente — se já houver roteiros daquele arquivo, ele
não faz nada, então restart não duplica. Para refazer do zero, `SEED_FORCE=1`.

O `shrek.txt` é montado como volume, não copiado para a imagem: trocar o corpus é
`docker compose restart api`, sem rebuild.

Painel em http://localhost:5175.

Dentro da rede do compose o WAHA alcança a API por `http://api:3333`, então o
webhook não depende de `host.docker.internal`.

### Desenvolvimento fora do container

```bash
cd apps/api && npm install && cp .env.example .env && npm run start:dev
```

```bash
cd apps/web && npm install && npm run dev
```

Nesse modo o painel sobe em `5175` com proxy do Vite, e o `.env` da API aponta para
as portas publicadas no host. O `prisma migrate dev` cria um shadow database, o que
exige permissão para criar bases (uma vez só, e só no MySQL do Hermes2):

```bash
docker exec hermes2-mysql mysql -uroot -proot -e "GRANT ALL PRIVILEGES ON *.* TO 'hermes2'@'%'; FLUSH PRIVILEGES;"
```

## Uso

1. **criar sessão** com um nome (`chip-01`) — o backend registra o webhook no WAHA.
2. **QR code** → ler no WhatsApp do chip.
3. Ao conectar, o WAHA manda `session.status: WORKING`; o sistema grava o número
   da sessão e inicia o aquecimento de 10–15 min.
4. Com ≥ 2 sessões prontas, o scheduler abre conversas sozinho. `forçar rodada`
   dispara na hora (respeitando janela e aquecimento).

## Configuração

`.env` do backend:

| Variável | Para quê |
|---|---|
| `WAHA_BASE_URL` / `WAHA_API_KEY` | acesso à API do WAHA |
| `PUBLIC_WEBHOOK_URL` | URL deste backend **alcançável pelo container do WAHA** |
| `WEBHOOK_SECRET` | HMAC do webhook; vazio desliga a verificação (só em dev) |
| `DEFAULT_TIMEZONE` | timezone das sessões novas |

Por sessão, no painel: janela de horário, faixa de resposta, faixa de
aquecimento, limite diário e liga/desliga.

## Como o roteiro vira mensagens

O seed (`prisma/parse-script.ts`) faz quatro coisas com o `.txt`:

1. **Extrai turnos** — blocos que começam com nome de personagem; rubricas de cena
   ficam de fora. O detector usa classes Unicode, não `A-Z`, senão nomes acentuados
   (`PINÓQUIO`, `ANÃO`, `CONGREGAÇÃO`) seriam descartados em silêncio.
2. **Agrupa em roteiros** de 6–14 turnos entre exatamente dois personagens.
3. **Descarta pares raros** (`keepFrequentPairs`) — duplas de cena de multidão
   rendem diálogo transacional que não passa por conversa real. Do Shrek sobram os
   três pares recorrentes: BURRO×SHREK, FIONA×SHREK, BURRO×FIONA.
4. **Divide falas longas** em mensagens de até 300 caracteres, sempre em fim de
   frase. Ninguém manda 700 caracteres num balão só, e cortar no limite deixava a
   última mensagem truncada no meio da palavra.

Como uma fala longa vira várias mensagens seguidas do mesmo personagem, cada
`ScriptLine` carrega `speaker` (0 ou 1) — a alternância **não** é por índice. Essas
mensagens seguidas saem na mesma janela do lock: soltá-lo entre elas
deixaria outra conversa se intrometer no meio da fala.

Resultado com o Shrek em português: 33 roteiros, 378 mensagens, média de 62 chars.

### Trocar o corpus

O parser é genérico para roteiros no formato `NOME` + fala. O arquivo é um volume,
então basta trocá-lo e recarregar:

```bash
docker exec -e SEED_FORCE=1 hermes2-api node dist-seed/seed.js
```

Fora do container:

```bash
cd apps/api && SEED_FORCE=1 SCRIPT_SOURCE=../../outro-roteiro.txt npm run seed
```

## API

| Método | Rota | |
|---|---|---|
| `GET/POST` | `/sessions` | listar / criar |
| `PATCH` | `/sessions/:id` | configurar janela, delays, warmup |
| `GET` | `/sessions/:id/qr` | QR code em base64 |
| `POST` | `/sessions/:id/start`, `/stop` | controlar no WAHA |
| `POST` | `/sessions/sync` | reconciliar estado com o WAHA |
| `GET` | `/conversations`, `/conversations/:id/messages` | acompanhar |
| `GET` | `/conversations/graph` | nós e arestas do grafo de quem fala com quem |
| `POST` | `/conversations/rotate` | forçar rodada de pareamento |
| `POST` | `/webhooks/waha` | receptor de eventos do WAHA |
