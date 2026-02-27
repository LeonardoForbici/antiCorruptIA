🛡️ AntiCorruptIA 

Plataforma open-source de análise de integridade pública com IA local

O AntiCorruptIA é uma plataforma open-source para análise de integridade, detecção de riscos e investigação de relacionamentos entre entidades públicas e privadas utilizando banco de dados em grafo e inteligência artificial executada 100% localmente.

Projetado para pesquisadores, jornalistas investigativos, auditores, órgãos públicos e desenvolvedores, o sistema permite identificar padrões suspeitos, conflitos de interesse e estruturas de influência com segurança e privacidade total dos dados.

🚀 Principais Recursos

📊 Banco de dados em grafo (Neo4j)
Modelagem avançada de relacionamentos complexos entre pessoas, empresas e órgãos públicos.

🤖 Inteligência Artificial Local (Ollama + LLaMA 3.1)
Análise de risco sem envio de dados para serviços externos.

🔗 Visualização interativa de rede
Interface gráfica com exploração dinâmica de conexões usando Cytoscape.js.

📥 Importação de dados (JSON e CSV)
Carregue datasets reais ou personalizados com facilidade.

🔎 Busca e gerenciamento de entidades
Crie, edite e explore entidades e seus relacionamentos.

⚠️ Detecção automática de risco
Sistema de pontuação com identificação de padrões suspeitos e recomendações.

🔒 Execução 100% local
Nenhum dado sai do seu computador.

🧱 Arquitetura
antiCorruptIA/
├── backend/          # Node.js + Express + TypeScript
├── frontend/         # React + Vite + TailwindCSS
└── docker-compose.yml # Infraestrutura Neo4j + Ollama
Stack Tecnológica

Backend

Node.js

Express

TypeScript

Neo4j Driver

Ollama API

Frontend

React

Vite

TailwindCSS

Cytoscape.js

Axios

Infraestrutura

Neo4j (Banco de dados em grafo)

Ollama (IA local)

CLAUDE OPUS 4.6

Docker (opcional)

📊 Modelo de Dados
Tipos de Entidade

PESSOA

EMPRESA

ORGAO_PUBLICO

CARGO

Tipos de Relacionamento

CHEFIA

DIRIGE

CONTRATOU

SOCIO / SOCIA

PARENTE

DOACAO_CAMPANHA

EX_FUNCIONARIO / EX_FUNCIONARIA

SUBORDINADA_A

🤖 Análise de Integridade com IA

O sistema utiliza um modelo LLaMA 3.1 executado localmente para analisar relacionamentos e gerar:

Pontuação de risco (0–100)

Classificação de risco (BAIXO, MÉDIO, ALTO, CRÍTICO)

Resumo da análise

Identificação de sinais de alerta

Recomendações investigativas

Nenhuma informação é enviada para serviços externos.

📋 Pré-requisitos

Node.js 18 ou superior

Neo4j Community Edition

Ollama

Docker (opcional, recomendado)

⚡ Instalação Rápida
1. Clonar o repositório
git clone https://github.com/seu-usuario/antiCorruptIA.git
cd antiCorruptIA
2. Iniciar Neo4j e Ollama

Usando Docker (recomendado)

docker compose up -d
docker exec anticorruptia-ollama ollama pull llama3.1

Ou instalação nativa

ollama pull llama3.1
3. Iniciar Backend
cd backend
npm install
npm run dev

Backend disponível em:

http://localhost:3001
4. Iniciar Frontend
cd frontend
npm install
npm run dev

Frontend disponível em:

http://localhost:5173
5. Acessar o sistema

Abra no navegador:

http://localhost:5173
🔌 API

Principais endpoints:

Método	Endpoint	Função
GET	/health	Status do sistema
GET	/graph	Retorna o grafo completo
GET	/search	Busca entidades
GET	/stats	Estatísticas
POST	/entity	Criar entidade
POST	/relationship	Criar relacionamento
POST	/import/json	Importar JSON
POST	/import/csv	Importar CSV
POST	/import/sample	Carregar dataset de exemplo
POST	/analyze	Executar análise de risco
🔒 Privacidade e Segurança

O AntiCorruptIA foi projetado com foco em soberania de dados:

Execução totalmente local

Nenhuma dependência de APIs externas

Nenhum envio de dados sensíveis

Controle total pelo usuário

🎯 Casos de Uso

Jornalismo investigativo

Auditoria pública

Pesquisa acadêmica

Análise de integridade corporativa

Due diligence

Investigações administrativas

🧪 Status do Projeto

Em desenvolvimento ativo.
