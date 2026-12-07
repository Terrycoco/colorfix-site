<?php
declare(strict_types=1);
namespace App\SOC\Services;
use App\SOC\Contracts\SOCTopicRepositoryInterface;
use App\SOC\Contracts\SOCContentRepositoryInterface;
use InvalidArgumentException;
use DomainException;
final class SOCNotebookService {
    public function __construct(private SOCTopicRepositoryInterface $topics, private SOCContentRepositoryInterface $content) {}
    private function id(mixed $v): int { $id = filter_var($v, FILTER_VALIDATE_INT); if (!$id || $id < 1) throw new InvalidArgumentException('Invalid ID.'); return $id; }
    private function title(mixed $v): string { if (!is_string($v) || trim($v)==='' || preg_match('/^.{1,255}$/us',trim($v))!==1) throw new InvalidArgumentException('Enter a title of 1–255 characters.'); return trim($v); }
    private function topic(mixed $v): int { $id=$this->id($v); if (!$this->topics->find($id)) throw new DomainException('Topic not found.'); return $id; }
    public function topics(): array { return $this->topics->listAll(); }
    public function writings(mixed $id): array { return $this->content->listByTopic($this->topic($id)); }
    public function changeTopic(array $in): array {
        $action=$in['action']??'';
        if ($action==='create') return ['id'=>$this->topics->create($this->title($in['title']??null))];
        $id=$this->topic($in['id']??null);
        if ($action==='rename') $this->topics->rename($id,$this->title($in['title']??null));
        elseif ($action==='delete') { if ($this->content->listByTopic($id)) throw new DomainException('Delete or move the writings before deleting this topic.'); $this->topics->delete($id); }
        else throw new InvalidArgumentException('Unknown action.');
        return ['id'=>$id];
    }
    public function changeContent(array $in): array {
        $action=$in['action']??''; $topic=$this->topic($in['topic_id']??null);
        if ($action==='create' || $action==='update') { if (!isset($in['content']) || !is_string($in['content'])) throw new InvalidArgumentException('Content must be text.'); }
        if ($action==='create') { $order=0; foreach ($this->content->listByTopic($topic) as $row) $order=max($order,(int)$row['sort_order']+1); return ['id'=>$this->content->create($topic,$in['content'],$order)]; }
        $id=$this->id($in['id']??null); $row=$this->content->find($id);
        if (!$row || (int)$row['topic_id']!==$topic) throw new DomainException('Writing not found in this topic.');
        if ($action==='update') $this->content->update($id,$in['content']);
        elseif ($action==='delete') $this->content->delete($id);
        else throw new InvalidArgumentException('Unknown action.');
        return ['id'=>$id];
    }
}
