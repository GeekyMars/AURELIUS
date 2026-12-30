import type { Workspace } from './schema';

/** Fictional local exhibit. All timestamps anchored to the visitor’s local calendar day. */
export function makeDemo(now: Date = new Date()): Workspace {
  const day=(offset: number) => {
    const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset,12);
    return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  return {
    version:1,
    tasks:[
      {id:'sample-t1',title:'Сверить карту восточного хребта',status:'doing',priority:'high',due:day(0)},
      {id:'sample-t2',title:'Отобрать образцы тёмного базальта',status:'todo',priority:'normal',due:day(1)},
      {id:'sample-t3',title:'Подписать карточки архива',status:'done',priority:'low',due:null}
    ],
    dotTasks:[
      {id:'sample-d1',title:'Собрать атлас ветров',status:'doing',priority:'normal',due:day(1),stage:'Сопоставление карт',progress:65,blocker:null},
      {id:'sample-d2',title:'Проверить ориентиры экспедиции',status:'todo',priority:'high',due:day(2),stage:'Ожидание координат',progress:0,blocker:'Нужен список ориентиров'},
      {id:'sample-d3',title:'Упорядочить опись линз',status:'done',priority:'low',due:day(-1),stage:'Опись готова',progress:100,blocker:null}
    ],
    projects:[
      {id:'sample-p1',title:'Атлас дюн',description:'Набор учебных карт для экспедиционного стола.',status:'active',version:'0.3'},
      {id:'sample-p2',title:'Медный меридиан',description:'Макет навигационного кольца для верхней галереи.',status:'paused',version:'0.1'}
    ],
    planner:[
      {id:'sample-s1',title:'Обход обсерватории',date:day(0),time:'10:30'},
      {id:'sample-s2',title:'Сверка звёздного каталога',date:day(1),time:'19:00'},
      {id:'sample-s3',title:'День полевых заметок',date:day(3),time:null}
    ],
    mcps:[
      {id:'sample-m1',title:'Архив',description:'Учебный пример источника карточек.',status:'available'},
      {id:'sample-m2',title:'Навигатор',description:'Учебный пример соединения без проверки статуса.',status:'unknown'},
      {id:'sample-m3',title:'Телеметрия станции',description:'Учебный пример отключённого источника.',status:'offline'}
    ],
    events:[
      {id:'sample-e1',title:'Добавлена карта',detail:'В демо-атлас включён северный сектор.',at:day(-1)+'T12:10:00Z'},
      {id:'sample-e2',title:'Завершена опись',detail:'Учебные карточки линз отсортированы.',at:day(-2)+'T09:30:00Z'}
    ],
    chats:[
      {id:'sample-c1',title:'Меридианный зал',summary:'Демонстрационная карточка: обсуждение настройки кольца.',updatedAt:day(-1)+'T14:00:00Z'},
      {id:'sample-c2',title:'Полевой журнал',summary:'Демонстрационная карточка: сводка экспедиции.',updatedAt:day(-2)+'T08:40:00Z'}
    ]
  };
}
