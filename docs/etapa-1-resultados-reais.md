# Etapa 1 - Resultados reais

Regra: um número só aparece se veio de um canal conectado ou foi informado pelo cliente, com data.

## O que mudou

- Aprovar um pacote só libera a publicação manual. Não cria anúncio, métrica nem "ovo de ouro".
- `getProvider()` devolve `null` quando o canal não tem integração real. A simulação só liga fora de produção, com `CACAREJAR_SIMULACAO=1`.
- A rotina que marcava campanhas como "enviado" a cada 30 minutos, sem publicar, foi removida.
- A revisão registra só a conferência de termos. Os revisores de marca e performance aprovavam sempre e saíram.
- As notas fixas do diagnóstico (62, 38 e 44) e as calculadas sobre o progresso saíram.
- A nota orgânica parte de zero. Antes, um perfil sem nada recebia 52 de 100. **As notas dos clientes vão cair.**
- Marcas sugeridas sem evidência aparecem como "hipótese", sem nota.
- Publicar sem informar número não conta mais como "medido". Editar um campo não apaga os outros nem o link.
- Resultados e campanhas mostram origem e data. A tela Resultados deixou de carregar sem fim.

## Banco

Não há mudança de schema nem migração. O que já estava gravado fica oculto na leitura, menos os avisos antigos de
"ovo de ouro", que só saem com a limpeza.

```bash
pnpm db:limpar-simulados              # só conta
pnpm db:limpar-simulados --aplicar    # grava uma cópia em JSON e limpa
```

Faça backup do banco antes de `--aplicar`. A cópia em JSON tem dados de clientes: guarde fora do repositório.

## Ordem para publicar

1. Backup do banco.
2. `.\scripts\deploy-hostinger.ps1 -Project cacarejar`, com este branch na cópia local.
3. No servidor, em `/var/www/cacarejar`: prévia da limpeza, conferir os totais e aplicar.

## Testes

```bash
pnpm test
TEST_DATABASE_URL=mysql://usuario:senha@127.0.0.1:3306/cacarejar_test pnpm test
```

Os testes com banco só rodam se o nome do banco contiver "test".
