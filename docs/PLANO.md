# Plano do moonlight-financas

O app junta as compras da casa pela nota fiscal, estima o estoque e, depois, soma o extrato do banco. A etapa 1 decide se o resto vale: a Sefaz precisa aceitar pedidos do servidor da Cloudflare.

## Decisões

| Tema | Decisão | Descartado |
| --- | --- | --- |
| Base | PWA no molde do academia: GitHub Pages, Firebase, uma conta da casa em todos os aparelhos | Securo e Actual com Grocy: exigem servidor ligado |
| Quem vê | Todos da casa veem tudo | Extrato privado por pessoa |
| Nota fiscal | QR Code, Cloudflare Worker, Sefaz, só pela chave e sem captcha. O Worker espera e repete quando a Sefaz derruba a conexão por excesso de pedidos. O CPF é descartado | Selenium com captcha. API oficial da Sefaz-SP: exige certificado digital do emitente |
| Funções da primeira versão | Além de nota, gasto manual, estoque e tetos: contas e assinaturas com vencimento, entradas e saldo, metas de economia, relatórios, lista de compras, preço dos itens por loja, abrir e corrigir compras | Quem comprou, até existir o login |
| Acabamento | Painéis, ícone por categoria e a linha do gasto do mês contra o teto. A lua que míngua conforme o teto é gasto é uma opção nos ajustes | Rosca por categoria, gasto por dia |
| Computador | Menu lateral, gráfico e tetos à esquerda, para comprar e últimas compras à direita | Três colunas, calendário, só a coluna do celular |
| Tablet em pé | Gráfico na largura toda, painéis em duas colunas embaixo e a barra do celular. Onde duas colunas não cabem, uma só | Barra em pé à esquerda, menu do computador, menu no topo, lista com a compra aberta ao lado |
| Navegação | No celular, barra embaixo com Início, Compras, Adicionar no meio, Casa (estoque e lista) e Dinheiro (contas, saldo e metas, tetos e relatórios). Abas no topo trocam de página dentro de Casa e de Dinheiro. A lua no topo do Início míngua com o teto e abre os Ajustes, onde se escolhe entre gráfico e lua. No computador, todas as páginas no menu lateral | Abrir na câmera, botão Mais, menu que abre por cima, lista de páginas no lugar das abas |
| Contas | Quanto falta pagar no mês, barra do que já foi pago e a lista. Paguei marca a conta e cria a do mês seguinte. A conta atrasada continua na lista. Conta apagada mantém no saldo o que já foi pago. Conta, entrada e meta novas ficam no Adicionar; tocar na linha corrige | Por prazo, calendário |
| Repetição da conta | A conta vence todo mês, todo ano ou em vezes, escolhido num menu. A conta em vezes mostra "3 de 5" e sai depois da última. A que muda de valor pergunta quanto veio ao tocar em Paguei, e o mês seguinte espera o último valor | Abas, chave, só quantas vezes, marcar os meses |
| Conta do ano no Saldo | A linha Para guardar divide o valor pelos meses até o do vencimento, contado junto. No mês em que vence, o Saldo desconta só o que falta | Descontar a conta inteira no vencimento, avisar sem descontar |
| Parcelas do cartão | Quantas vezes se diz ao conferir a nota paga no crédito. O Saldo desconta só a parcela do mês, a primeira no mês da compra; o teto e o gasto do mês contam a compra inteira. Compra paga com vale fica fora do Saldo | Primeira parcela no mês seguinte ou pelo fechamento da fatura |
| Preço que subiu | Uma seta ao lado do valor, ao conferir a nota, para o que subiu 5% ou mais desde a última compra | Seção própria, etiqueta, aviso ao salvar |
| Quanto o item dura | Dias e custo por mês na página do item, e os cinco que mais pesam nos Relatórios | Linha no Estoque, marcas no gráfico |
| Entrega e devolução | A compra online fica em A caminho, no Início, até alguém tocar em Chegou. Aí o app mostra o último dia para devolver (7 dias, pela lei) e o põe no calendário do celular | Aviso junto das contas, painel Prazos |
| Garantia | Meses anotados na folha do item, só em Eletrônicos | Preencher 12 meses sozinho, página de garantias |
| Saldo e metas | O que sobra no mês, a conta que leva a ele (entradas, contas, compras) e as metas com quanto guardar por mês | Cascata, um bloco por meta |
| Relatórios | Barras de gasto por mês e, por categoria, o que subiu ou caiu contra o mês anterior, os dois até o mesmo dia do mês | Tabela, linhas por categoria |
| Lista de compras | Quanto deve custar no topo, campo para adicionar e itens por categoria. Nasce do que acabou ou acaba na semana. O item marcado fica no carrinho até o fim do dia; salvar a nota tira da lista o que foi comprado | Por motivo, por loja |
| Preço do item | Último preço por quilo, litro ou unidade, linha no tempo por loja e onde se pagou menos. Conta o preço da nota, antes do desconto. Abre pela pesquisa em Compras | Uma barra por loja, tabela |
| Compra aberta | Página própria com total, desconto, a conta de cada item e Apagar compra. Tocar no item abre o Trocar | Painel sobre a lista |
| Início | Gasto do mês em destaque com o que resta ao lado, a linha do mês, as contas atrasadas ou que vencem em até 7 dias (com Paguei; sem conta, o painel some), os três tetos mais apertados e as três últimas compras. Cada teto mostra nome, o que resta e uma barra fina | Só avisos, compras dentro de cada teto, tetos sem barra |
| Gasto manual | Teclado já aberto no valor, com lugar, categoria e data preenchidos | Formulário comum, câmera e valor juntos |
| Ler a nota | No celular, câmera em tela cheia que lê sozinha o QR Code ou o código de barras, com Foto ou arquivo e Digitar chave embaixo. A foto também serve pelos 44 números impressos, lidos no próprio aparelho. A chave se digita em onze caixas de 4 números. No computador, área para arrastar, colar ou escolher a imagem, o PDF ou o XML e um campo para a chave ou o link. Enquanto a Sefaz responde, a imagem para e a moldura mostra que está buscando. Câmera bloqueada e nota recusada usam a mesma tela, sem a imagem | Cartão na página, painel sobre o Início, três abas, ler várias notas seguidas, voltar ao Início na hora |
| Compra online | O PDF ou o XML da nota, lido no próprio aparelho. Do comprador, nada é guardado. O frete e o desconto se dividem entre os itens. Quando os itens não somam o total, um aviso aparece no topo, e o XML corrige. Quando os itens e o total estão confirmados na página, a sobra entra como imposto ou desconto, sem aviso. PDF escaneado ou com itens ilegíveis vale pela chave. Quando só a chave é lida, abre o gasto com a loja já conhecida e a linha Tem o PDF ou o XML?; salvo só o valor, a compra mostra Faltam os itens, e o arquivo completa a mesma compra | Serviço de terceiro que consulta a nota. Portal nacional: exige captcha. Perguntar antes, trocar os botões da câmera, cobrar no Início |
| Nota sem internet | O aparelho guarda a chave e busca os itens quando a internet volta. O Início mostra o painel Notas para conferir, que some quando não há nota. O app guarda os próprios arquivos no aparelho e abre sem internet a partir da segunda vez. Sair da conta apaga os itens e mantém a chave; a nota que veio de arquivo sai inteira, porque a Sefaz não a devolve pela chave | Avisar e pedir o papel de novo, lista em Compras ou no Adicionar |
| Conferir a nota | Dúvidas no topo, os outros itens em linhas juntas, com a soma de cada categoria, e depois o frete e o desconto | Uma dúvida por vez, salvar sem conferir |
| Tela do estoque | Por urgência: acabou, acaba esta semana, tem em casa. Botão Acabou em toda linha | Por categoria, lista de compras primeiro, quantidade com mais e menos |
| Categorias | Mercado, Lanches, Limpeza, Higiene, Casa, Saúde, Transporte, Educação, Lazer, Roupas, Pets, Eletrônicos e Outros. Regras por item, que aprendem com as correções. Item de compra online que nenhuma regra conhece vai para Outros | IA externa, categoria por loja |
| Compras | Por dia, a mais nova no topo, com pesquisa. Abre com três meses, e Mostrar mais traz outros três; a pesquisa olha todos | Por loja, por categoria, calendário, um mês por vez, meses fechados |
| Tetos | Todas as categorias numa lista de campos, salvas juntas | Um teto por vez, ajuste arrastando |
| Nome do item | Um dicionário troca as abreviações da nota pelas palavras certas e separa o tamanho (litros, gramas, unidades), que conta na quantidade do estoque. O app já preenche o produto, e a pessoa só troca o que estiver errado: salvar a nota confirma cada nome novo, uma vez por loja. A loja (CNPJ) e o código do item guardam a ligação; se o texto mudar, o app pergunta de novo. Se a loja trocar o código, o app acha o produto pelo mesmo texto naquela loja; se o texto servir a dois produtos, pergunta. Marcas diferentes contam como o mesmo produto. Sem confirmação, o valor entra no gasto e o item fica fora do estoque | Juntar só pelo texto: cada loja abrevia de um jeito |
| Previsão do estoque | Um item só ganha data de fim depois da segunda compra ou do primeiro Acabou. Antes disso, mostra a data da compra | Estimar com uma compra só |
| Estoque | Mercado, limpeza e higiene. Ritmo estimado pelas compras, corrigido com um toque | Baixa manual de cada item |
| Entrar | A lua em cima, nome e senha embaixo, perto do polegar. Logo depois, uma tela própria pede a senha da casa, com a lua nova, apagada enquanto a casa está trancada, e nada abre sem ela. A primeira pessoa cria a senha digitando uma vez, com ela à vista e o aviso de que ninguém consegue recuperar. As duas aparecem uma vez por aparelho, até a pessoa sair da conta; o aparelho guarda a chave, não a senha | Tocar no nome, um passo por vez, painel sobre o app, pedir a senha da casa só em Dinheiro, digitar a senha a cada abertura |
| Cifra | Entradas, contas, assinaturas, metas e tetos são cifrados no aparelho com a senha da casa, como o extrato, antes de ir ao Firebase. Cada registro é cifrado sozinho, para dois aparelhos não apagarem as mudanças um do outro. Entra junto com o login. Avisos de vencimento só aparecem com o app aberto. Compras, itens, preços, estoque e lista ficam legíveis, para o Databricks | Guardar salário e contas em texto legível no Firebase |
| Extrato | OFX do Nubank PF, cifrado no aparelho com a senha da casa. Perder a senha perde o extrato | Pluggy: um terceiro leria os dados |
| Pix e boleto | Formulário, código do boleto e leitura do comprovante no próprio aparelho. Cifrados como o extrato | |
| Duplicidade | Nota e extrato com mesmo valor e data próxima viram um gasto. Na dúvida, o app pergunta | Confirmar cada par |
| Alertas | Teto por categoria desde o início, comparação com a média após uns três meses | |
| Databricks | Só compras e estoque, na etapa 5. O app funciona sem ele | Hospedar o app: o plano grátis desliga apps após 24 horas |
| Fora | Conta PJ por enquanto. O extrator SAT fica em `self_development`, sem uso | |

## Etapas

Cada etapa só avança depois do teste no celular.

1. **Sefaz pela Cloudflare.** Publicar o Worker e ler cupons reais com `just probe`, com o login de uma pessoa da casa, porque o Worker recusa quem não entrou. Se a Sefaz recusar, a leitura do QR Code volta a ser decisão aberta.
2. **Primeira versão.** Login com a senha da casa e a cifra, QR Code, categorias, lançamento manual, estoque, tetos e as outras funções da tabela. Os CSVs de 2025 do extrator antigo entram como histórico.
3. **Compras online.** Nota por PDF e XML; depois código de barras, foto e chave.
4. **Extrato.** OFX, união com as notas, boletos e comprovante de Pix. Testar também o Nubank para IAs, só com permissão de consulta.
5. **Databricks.** Previsão, agente de sugestões e comparação com a média.

As telas passam por um board do `pick` antes de serem construídas.
