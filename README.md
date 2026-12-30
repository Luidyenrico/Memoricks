# Memoricks

Aplicação pessoal para aprender qualquer assunto com grupos e cards personalizáveis. Frontend em Next.js/React/TypeScript; API em FastAPI/SQLAlchemy/SQLite.

## Executar localmente

Requisitos: Python 3.10+ e Node.js 20.9+.

Na primeira instalação:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend
npm ci
```

Para usar o sistema, mantenha dois terminais abertos. No primeiro, a partir da pasta do projeto:

```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

No segundo:

```powershell
cd frontend
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Abra http://127.0.0.1:3000. Para encerrar, pressione Ctrl+C nos dois terminais. A documentação da API fica em http://127.0.0.1:8000/docs.

## Organizar e aprender

A biblioteca tem apenas **grupo → cards**. Use um nome como Inglês, Python ou História; abrir um grupo mostra seus cards diretamente.

- **Início:** revisões pendentes, progresso e atalhos diretos para estudar.
- **Meus grupos (`/themes`):** lista simples, sem expansões. **Novo grupo** pede apenas o nome e abre os cards imediatamente. Grupos maiores podem ser encontrados pela busca de nome.
- **Grupo (`/study-groups/<id>`):** **Revisar** (ou **Praticar** quando está em dia), **Criar card**, busca e listas **Em estudo** e **Aprendidos**. Os cards mantêm conteúdo, modelo e progresso próprios.
- **Estatísticas:** um filtro de grupo e um filtro de período. Distribuição por grupo, datas de criação e de marcação como aprendido; não há histórico de cada revisão.
- **Configurações:** idioma padrão das explicações.

**Configurar grupo** reúne nome, descrição e orientação opcional para a IA. **Layout dos cards** abre um editor próprio para escolher os campos e a aparência da frente e do verso, com prévia imediata. Fonte e cores atualizam os campos correspondentes dos cards existentes; alterações estruturais podem ser aplicadas individualmente pelo editor de cada card, preservando seu progresso.

## Criar cards

**Criar card** abre o editor com preenchimento manual ou IA. O modelo inicial já tem pergunta e resposta, com exemplo e dica opcionais. Cards criados manualmente não chamam IA. Na criação com IA, o texto digitado preenche o primeiro campo obrigatório da frente do card. A IA completa os demais campos. Enter gera e salva; Shift+Enter insere uma linha. Os cards salvos aparecem em **Criados agora**, onde podem ser editados ou excluídos. Falhas mantêm a entrada e confirmações podem ser repetidas sem duplicar cards enquanto o editor está aberto.

**Criar vários cards com IA** fica dentro de **Criar card**. Cole o material, organize as perguntas e confira o texto da frente de cada card. O material de apoio serve de contexto para a IA. Gere e revise as prévias antes de salvar. São aceitos até 40.000 caracteres e 50 entradas por fila. O rascunho fica no armazenamento da aba ao fechar o editor ou recarregar; a geração exige a página aberta e retomada após recarregar. Fechar a aba pode descartar o rascunho. Limites do provedor pausam ou aguardam antes de tentar novamente; não há chamadas reais de IA nos testes.

A confirmação do lote é atômica e idempotente. Salvar apenas os cards gerados encerra a fila e descarta os pendentes, conforme o aviso na tela. Exclusões individuais pedem confirmação; grupos só podem ser excluídos quando vazios.

## Compatibilidade dos grupos existentes

Os antigos subgrupos aparecem como grupos independentes, mantendo IDs, cards, modelos, cores e progresso. Por exemplo, Tecnologia → Python passa a aparecer como Python. As orientações herdadas do antigo tema são incluídas nas configurações do grupo. Ao editar, essas orientações tornam-se independentes sem alterar os outros grupos.

Na primeira inicialização, uma migração com backup preserva temas antigos vazios criando um grupo utilizável para cada um. Nenhum card é movido ou regravado para essa adaptação. A estrutura histórica do SQLite e os endpoints antigos permanecem como compatibilidade interna. A interface usa `/study-groups` e `/study-statistics`, sem expor a hierarquia antiga.

Links `/subgroups/<id>` redirecionam para os mesmos cards; links antigos de revisão continuam válidos. `/groups/<id>` e `/review` levam à biblioteca. A interface, os cards e a geração em lote usam `/study-groups`.

## Revisão

As filas e listas pertencem a cada grupo. Não há quiz nesta versão. A revisão abre uma tela própria em `/review/<grupo>`, com o menu lateral oculto e sem rolagem da página. A sessão ocupa a largura disponível, mantendo o controle de tema e o botão de saída; ao sair, a navegação é restaurada. Clique no card para alternar entre pergunta e resposta. Conteúdos longos têm rolagem interna, preservando fontes e cores. Os controles ficam fixos na parte inferior. O X no canto superior direito encerra a sessão e volta ao ponto de entrada; as respostas já confirmadas continuam salvas. Sessões iniciadas na biblioteca retornam à lista de grupos; sessões iniciadas no grupo ou por link direto retornam aos seus cards. Durante um salvamento, o X aguarda a confirmação da API.

| Resposta | Próxima revisão |
| --- | --- |
| Difícil | Em 5 minutos |
| Médio | Em 1 hora |
| Fácil | Em 1 dia |
| Dominei completamente | Vai para Aprendidos |

**Dominei completamente** só aparece após revelar a resposta de um card cuja classificação anterior é Fácil. O backend também verifica essa regra. Marcar Fácil em uma revisão libera a opção em uma revisão posterior; a prática livre permite revisar antes do agendamento.

A prática livre também atualiza o agendamento. A revisão só avança depois que a API confirma o salvamento. Para avançar ao próximo card, escolha uma classificação após revelar a resposta. Cada sessão carrega até 200 cards; listas têm busca e paginação. Datas são armazenadas em UTC e exibidas no horário local.

## IA e ambiente

### Acesso somente pelo Google

A tela de acesso usa apenas **Continuar com Google**. No primeiro acesso uma conta é criada; nos seguintes, o mesmo identificador Google recupera a conta e seus dados. As sessões usam cookies HttpOnly, com validade de 14 dias e revogação ao sair.

Cadastro e login por e-mail/senha foram removidos da interface e da API (`/auth/register` e `/auth/login` não existem mais). Não há senha do Memoricks para recuperar. A recuperação do acesso à conta Google é feita pelo próprio Google. Os dados e vínculos das contas existentes são preservados. Colunas históricas de senha permanecem no banco apenas por compatibilidade com migrações antigas, sem uso para autenticação; contas antigas com senha não são vinculadas automaticamente por coincidência de e-mail.

O modo de contas usa o SQLite existente. Antes de ativá-lo, instale as dependências atualizadas de `backend/requirements.txt` e configure `backend/.env` com `MULTIUSER_ENABLED=1`, `GOOGLE_CLIENT_ID`, `MEMORICKS_OWNER_EMAIL` e `CORS_ORIGINS`. Configure `NEXT_PUBLIC_GOOGLE_CLIENT_ID` em `frontend/.env.local`. O e-mail proprietário recebe os temas, cards e configurações já existentes. A primeira inicialização cria um backup do banco antes de vincular esses dados; contas novas começam vazias. O acesso é aberto a qualquer conta Google autorizada pelo aplicativo OAuth.

Durante testes locais, adicione a origem exata do frontend ao cliente Google, incluindo a porta (por exemplo, `http://localhost:3001`); use o mesmo nome de host no frontend e na API para compartilhar o cookie. Para publicar, use `https://memoricks.tech`, `AUTH_COOKIE_SECURE=1` e sirva a API no mesmo domínio sob `/api`, encaminhando esse caminho ao FastAPI sem o prefixo `/api`. Configure `NEXT_PUBLIC_API_URL=https://memoricks.tech/api` no build do frontend. O botão de login usa o fluxo de janela do Google, sem URL de redirecionamento.

O login Google exige o cookie de desafio e o mesmo `nonce` no token assinado. Se o desafio expirar ou o carregamento do Google falhar, use **Tentar Google novamente**. A validação admite 60 segundos de diferença de relógio; mantenha o horário do servidor sincronizado. A consulta de certificados respeita o proxy e os certificados TLS configurados no ambiente do processo: corrija proxies inválidos no serviço que inicia a API, sem desligar essas configurações no código.

Depois da migração de contas, mantenha `MULTIUSER_ENABLED=1`. A API recusa iniciar esse banco em modo local para evitar expor os dados de todas as contas sem autenticação. Bancos locais ainda não migrados continuam funcionando sem login.

O Google OAuth precisa estar em modo de produção para aceitar qualquer conta; em modo de teste, só os usuários de teste conseguem entrar. O Client ID é público, mas não coloque o Client secret no repositório. Faça backups regulares do SQLite e dos arquivos de configuração do servidor.

Copie `backend/.env.example` para `backend/.env` e configure a Groq:

```env
GROQ_API_KEY=sua_chave_aqui
GROQ_MODEL=openai/gpt-oss-120b
GROQ_FALLBACK_MODEL=openai/gpt-oss-20b
```

Sem chave, a geração entrega uma prévia marcada como demonstração. Preencha os campos manualmente para obter conteúdo de estudo. A disponibilidade de geração real depende do provedor e de sua quota. O limite de saída padrão é de 6000 tokens e pode ser ajustado por `GENERATION_MAX_TOKENS`.

O frontend usa `http://127.0.0.1:8000`. Para outro endereço, configure `NEXT_PUBLIC_API_URL` em `frontend/.env.local`. O CORS permite as origens locais na porta 3000; outras origens podem ser configuradas em `CORS_ORIGINS`.

O banco padrão fica em `backend/memoricks.db`, independentemente da pasta de execução. `DATABASE_URL` permite uma base SQLite alternativa. O modo local usa uma base ainda não migrada; bases com contas exigem autenticação Google.

## Migração e dados antigos

A inicialização executa uma migração atômica e única para o modelo geral. Antes de qualquer mudança na base existente, cria um backup completo em `backend/backups/memoricks-before-v3-<data UTC>.db`. Se houver erro, a transação é revertida.

Os termos antigos vão para **Línguas → respectivo idioma**, preservando IDs, entrada, conteúdo, dificuldade, datas e estado aprendido. As tabelas antigas permanecem como arquivo sem alterações; a aplicação passa a usar a tabela `cards`. Dados legados incompletos ficam disponíveis para edição, mas fora da fila de revisão. As antigas preferências de IA são usadas para iniciar os modelos dos subgrupos de idiomas.

Também são criados **Tecnologia → Python** e **Tecnologia → IA**, inicialmente vazios. A marca de migração evita duplicações e não recria itens excluídos posteriormente.

Para voltar ao backup: pare o backend, guarde uma cópia do banco atual, restaure o arquivo de backup como `backend/memoricks.db` e use a versão anterior do código. Iniciar a versão atual sobre um backup antigo executa novamente a migração.

Atualizações usam versões para evitar sobrescrever edições feitas em outra janela. A versão do modelo também é conferida ao salvar. Se o contexto ou o modelo mudar durante uma geração, a prévia é recusada e a interface orienta a gerar novamente.

## Organização

```text
backend/app/
  models.py           Temas, subgrupos, cards e perfil
  schemas.py          Validação de modelos, campos e solicitações
  templates.py        Modelos iniciais e validação de conteúdo
  generation.py       Geração de uma prévia estruturada pela Groq
  migrations.py       Backup e migração dos dados antigos
  crud.py             Métricas, consultas e gravações com versão
  routers/            Endpoints de temas, subgrupos, cards e perfil
frontend/src/
  app/                Rotas e estilos globais
  components/         Telas, editor, revisão e componentes compartilhados
  lib/                API tipada, carregamento, datas, idiomas e tema
```

## Verificação

Backend, com bases temporárias e IA simulada:

```powershell
cd backend
.\venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

Frontend:

```powershell
cd frontend
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Os testes de navegador usam a API real na porta 8100 com banco descartável e sem a chave de IA. A interface de teste roda na porta 3100 e usa a pasta `.next-e2e`, separada da aplicação local. Somente os cenários de resposta da IA e de falha de rede usam interceptações. Os testes não modificam seus cards.
