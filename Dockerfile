###################
# BUILD FOR LOCAL DEVELOPMENT
###################

FROM node:16.17-alpine As development

WORKDIR /usr/src/app

COPY --chown=node:node package.json package-lock.json ./

RUN npm ci

COPY --chown=node:node . .

USER node

###################
# BUILD FOR PRODUCTION
###################

FROM node:16.7-alpine As build

WORKDIR /usr/src/app

COPY --chown=node:node package.json package-lock.json ./

COPY --chown=node:node --from=development /usr/src/app/node_modules ./node_modules

COPY --chown=node:node . .

RUN npm run build

ENV NODE_ENV production

RUN npm ci --production

USER node

###################
# PRODUCTION
###################

FROM node:16.7-alpine As production

COPY --chown=node:node --from=build /usr/src/app/node_modules ./node_modules
COPY --chown=node:node --from=build /usr/src/app/dist ./dist

CMD [ "node", "dist/main.js" ]
