# Sexta Marcha — Angular + Firebase

## Estrutura

- `src/app/app.component.ts|html|css`: shell, menu e rodapé
- `src/app/pages/`: páginas com TS, HTML e CSS separados
- `src/app/components/`: componentes reutilizáveis
- `src/app/core/`: integração Firebase e serviços existentes
- `src/app/data/`: catálogos de cursos e soluções
- `src/app/app.routes.ts`: rotas lazy-loaded
- `src/environments/environment.ts`: configuração pública do Firebase
- `functions/`: Cloud Functions (backend; não roda no GitHub Pages)

## Executar

```bash
npm ci
npm start
npm run build
```

## Rotas

- `/` — landing institucional
- `/educacao-no-transito` — catálogo e apresentação comercial
- `/cadastro-despachante` — cadastro com autenticação Firebase
- `/portal` — área comercial do despachante
- `/solucoes/:slug` — detalhes de soluções

## Publicação

GitHub Pages: push para `main` executa `.github/workflows/deploy.yml`.
Configure Settings > Pages > Source: GitHub Actions.
A rota Angular em acesso direto usa `404.html` como fallback no GitHub Pages.

## Pagamento

O aluno paga o preço do site no Mercado Pago, direto para a 6ª Marcha, sem divisão. O preço sai do servidor. No localhost, com `pagamentoSimulado`, o catálogo de homologação continua no fluxo simulado.

Antes de qualquer deploy das functions é preciso:

- plano Blaze no projeto Firebase
- gravar os segredos `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, `ORACULO_EMAIL` e `ORACULO_SENHA`
- definir `MERCADOPAGO_NOTIFICATION_URL` e `PUBLIC_SITE_URL`
- criar a conta Mercado Pago e, no painel, apontar a notification_url e o segredo do webhook
- colocar `pagamentoSimulado` em falso fora do localhost

`confirmSandboxCheckout` e `simulateCoursePayment` saíram dos exports. Elas ainda podem existir na nuvem. Tirá-las de produção exige um deploy explícito de remoção. Esse deploy não deve ser feito agora.

## Atenção antes de liberar vendas reais

- Conferir configuração Firebase e App Check, habilitar Authentication, Firestore e Functions.
- Revisar regras Firestore existentes antes de fazer deploy.
- Homologar cadastro e aprovação de parceiros, confirmação de e-mail e recuperação de senha.
- Checkout, matrícula, comissões e repasses automáticos **ainda não estão operacionais**.
- Nunca versionar credenciais de contas de serviço ou segredos do provedor de pagamentos.
